"""Moodle enrichment, bidirectional grade sync, and SSRF-safe file proxy for defenses."""

import asyncio
import html
import logging
import re
from collections import defaultdict
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, unquote, urlencode, urlparse, urlunparse
from uuid import UUID

import httpx
from fastapi import status
from fastapi.responses import StreamingResponse
from psycopg.errors import UniqueViolation

from app.infra.auth import CurrentUser
from app.infra.config import Settings
from app.infra.db import DbConn
from app.infra.errors import AppError, ErrorCode, bad_request, conflict, not_found
from app.infra.moodle import MoodleClient, require_resolved_moodle_token, resolve_moodle_token
from app.modules.defenses.repositories import bookings as bookings_repo
from app.modules.defenses.repositories import sessions as sessions_repo
from app.modules.defenses.schemas import (
    MoodlePullRequest,
    MoodlePullResponse,
    MoodlePushRequest,
    MoodlePushResponse,
    MoodleSubmissionFile,
    MoodleSubmissionLink,
    MoodleSubmissionLinkKind,
    MoodleSubmissionStatus,
    MoodleSyncSkippedItem,
    MoodleSyncStatus,
    TeacherRowMoodleInfo,
    TeacherTableRowResponse,
)
from app.modules.defenses.services.sessions import ensure_session_owner

logger = logging.getLogger(__name__)

_GRADE_EPS = 1e-4
_MAX_FILE_BYTES = 25 * 1024 * 1024
_URL_RE = re.compile(r"https?://[^\s\"'<>)\]]+", re.IGNORECASE)
_TAG_RE = re.compile(r"<[^>]+>")
_ACTIVE_MIME_SUBSTRINGS = ("html", "svg", "xml", "javascript", "ecmascript")


def _strip_token_param(url: str) -> str:
    parsed = urlparse(url)
    params = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True) if k != "token"]
    return urlunparse(parsed._replace(query=urlencode(params)))


def _classify_link(url: str) -> tuple[MoodleSubmissionLinkKind, str]:
    host = (urlparse(url).netloc or "").lower()
    path = (urlparse(url).path or "").lower()
    if "docs.google.com" in host and "/document/" in path:
        return "gdoc", "Google Doc"
    if "colab.research.google.com" in host:
        return "colab", "Colab"
    if "github.com" in host:
        return "github", "GitHub"
    if "eolymp.com" in host:
        return "eolymp", "Eolymp"
    return "link", "Посилання"


def _parse_unix_utc(raw_ts: Any) -> datetime | None:
    try:
        ts = int(raw_ts or 0)
    except (TypeError, ValueError):
        return None
    if ts <= 0:
        return None
    return datetime.fromtimestamp(ts, tz=UTC)


def parse_moodle_submission(
    submission: dict[str, Any] | None,
) -> tuple[
    MoodleSubmissionStatus,
    datetime | None,
    list[MoodleSubmissionLink],
    list[MoodleSubmissionFile],
    str,
]:
    """Extract clean submission status, timestamp, links, token-free files, and plain text."""
    if not submission:
        return "new", None, [], [], ""

    raw_status = str(submission.get("status") or "new").lower()
    sub_status: MoodleSubmissionStatus = (
        "submitted" if raw_status == "submitted" else "draft" if raw_status == "draft" else "new"
    )
    submitted_at = _parse_unix_utc(submission.get("timemodified"))

    text_chunks: list[str] = []
    links: list[MoodleSubmissionLink] = []
    seen_urls: set[str] = set()
    files: list[MoodleSubmissionFile] = []

    for plugin in submission.get("plugins", []) or []:
        if not isinstance(plugin, dict):
            continue
        for field in plugin.get("editorfields", []) or []:
            if not isinstance(field, dict):
                continue
            raw_html = str(field.get("text") or "")
            if not raw_html:
                continue
            unescaped = html.unescape(raw_html)
            for match in _URL_RE.findall(unescaped):
                clean_url = match.rstrip(".,;:!?")
                if clean_url not in seen_urls:
                    seen_urls.add(clean_url)
                    kind, label = _classify_link(clean_url)
                    links.append(MoodleSubmissionLink(kind=kind, label=label, url=clean_url))
            stripped = _TAG_RE.sub(" ", unescaped)
            collapsed = re.sub(r"\s+", " ", stripped).strip()
            if collapsed:
                text_chunks.append(collapsed)

        for area in plugin.get("fileareas", []) or []:
            if not isinstance(area, dict):
                continue
            for file_obj in area.get("files", []) or []:
                if not isinstance(file_obj, dict):
                    continue
                raw_url = str(file_obj.get("fileurl") or "").strip()
                if not raw_url:
                    continue
                filename = str(file_obj.get("filename") or "").strip()
                if not filename:
                    filename = unquote(Path(urlparse(raw_url).path).name) or "file"
                files.append(
                    MoodleSubmissionFile(
                        filename=filename,
                        mimetype=str(file_obj.get("mimetype") or "application/octet-stream"),
                        filesize=max(0, int(file_obj.get("filesize") or 0)),
                        file_url=_strip_token_param(raw_url),
                    )
                )

    text_preview = " ".join(text_chunks)[:1500]
    return sub_status, submitted_at, links, files, text_preview


def _grades_equal(a: float | None, b: float | None) -> bool:
    return a is not None and b is not None and abs(a - b) < _GRADE_EPS


def compute_sync_status(
    *,
    mapped: bool,
    status: str,
    local_grade: float | None,
    synced_grade: float | None,
    moodle_grade: float | None,
) -> MoodleSyncStatus:
    """Compute canonical synchronization state between local booking and Moodle grade."""
    if not mapped:
        return "not_linked"
    if status != "completed" or local_grade is None:
        return "ungraded"
    if moodle_grade is not None:
        if _grades_equal(moodle_grade, local_grade):
            return "synced"
        if synced_grade is not None and _grades_equal(moodle_grade, synced_grade):
            return "outdated"
        return "conflict"
    if synced_grade is not None and not _grades_equal(synced_grade, local_grade):
        return "outdated"
    return "pending"


def validate_moodle_file_url(file_url: str, moodle_base_url: str) -> str:
    """Strict SSRF guard allowing only Moodle webservice pluginfile URLs on configured host."""
    raw = (file_url or "").strip()
    if not raw or any(ord(ch) < 32 for ch in raw):
        raise bad_request("Invalid Moodle file URL.")

    base = urlparse(moodle_base_url.strip())
    parsed = urlparse(raw)
    if not base.netloc or parsed.scheme.lower() != base.scheme.lower():
        raise bad_request("Invalid Moodle file URL.")
    if "@" in parsed.netloc or parsed.netloc.lower() != base.netloc.lower():
        raise bad_request("Invalid Moodle file URL.")

    raw_path = parsed.path or ""
    decoded_path = unquote(raw_path)
    double_decoded_path = unquote(decoded_path)
    if not raw_path.startswith("/webservice/pluginfile.php/"):
        raise bad_request("Invalid Moodle file URL.")
    if "\\" in raw_path or "\\" in decoded_path or "\\" in double_decoded_path:
        raise bad_request("Invalid Moodle file URL.")
    if (
        ".." in raw_path.split("/")
        or ".." in decoded_path.split("/")
        or ".." in double_decoded_path.split("/")
    ):
        raise bad_request("Invalid Moodle file URL.")

    return _strip_token_param(raw)


def _sanitize_download_filename(raw_name: str) -> str:
    base_name = Path(raw_name.replace("\\", "/")).name
    cleaned = re.sub(r'[^a-zA-Z0-9._\- ]+', "_", base_name).strip(" .")
    return cleaned[:120] or "submission_file"


def _build_email_to_moodle_uid(enrolled_users: list[dict[str, Any]]) -> dict[str, int]:
    mapping: dict[str, int] = {}
    for u in enrolled_users:
        email = str(u.get("email") or "").strip().lower()
        uid = u.get("id")
        if email and uid is not None:
            try:
                mapping[email] = int(uid)
            except (TypeError, ValueError):
                continue
    return mapping


async def enrich_session_table(
    conn: DbConn,
    settings: Settings,
    user: CurrentUser,
    session_row: dict[str, Any],
    table_rows: list[TeacherTableRowResponse],
    x_moodle_token: str | None,
) -> tuple[bool, str | None, list[TeacherTableRowResponse]]:
    """Best-effort parallel batch enrichment of queue rows with Moodle submissions and grades."""
    raw_course_id = session_row.get("moodle_course_id")
    if raw_course_id is None:
        return False, None, table_rows

    assignment_ids = list(
        dict.fromkeys(
            row.assignment.moodle_assignment_id
            for row in table_rows
            if row.assignment.moodle_assignment_id is not None
        )
    )
    if not assignment_ids:
        return False, None, table_rows

    try:
        token, _ = await resolve_moodle_token(conn, settings, user.id, x_moodle_token)
    except AppError as exc:
        return False, exc.message, table_rows

    if token is None:
        return False, None, table_rows

    course_id = int(raw_course_id)
    client = MoodleClient(settings.moodle_base_url)
    try:
        enrolled_users, subs_by_assign, grades_by_assign, assign_meta = await asyncio.gather(
            client.get_enrolled_users(token, course_id),
            client.get_submissions(token, assignment_ids),
            client.get_grades(token, assignment_ids),
            client.get_course_assignments(token, course_id),
        )
    except AppError as exc:
        return False, exc.message, table_rows

    email_to_uid = _build_email_to_moodle_uid(enrolled_users)
    cmid_by_assign = {int(a["id"]): int(a.get("cmid") or 0) for a in assign_meta}
    sub_lookup: dict[tuple[int, int], dict[str, Any]] = {}
    for aid, subs in subs_by_assign.items():
        for sub in subs:
            uid = sub.get("userid")
            if uid is not None:
                try:
                    sub_lookup[(aid, int(uid))] = sub
                except (TypeError, ValueError):
                    continue

    base_url = settings.moodle_base_url.rstrip("/")
    enriched: list[TeacherTableRowResponse] = []
    for row in table_rows:
        aid = row.assignment.moodle_assignment_id
        moodle_uid = email_to_uid.get(row.student_email.strip().lower())
        if aid is None or moodle_uid is None:
            info = TeacherRowMoodleInfo(
                mapped=False,
                moodle_user_id=moodle_uid,
                sync_status="not_linked",
            )
            enriched.append(row.model_copy(update={"moodle": info}))
            continue

        sub_status, submitted_at, links, files, text_preview = parse_moodle_submission(
            sub_lookup.get((aid, moodle_uid))
        )
        moodle_grade = grades_by_assign.get(aid, {}).get(moodle_uid)
        cmid = cmid_by_assign.get(aid, 0)
        grader_url = (
            f"{base_url}/mod/assign/view.php?id={cmid}&action=grader&userid={moodle_uid}"
            if cmid > 0
            else None
        )
        sync_status = compute_sync_status(
            mapped=True,
            status=row.status,
            local_grade=row.grade,
            synced_grade=row.moodle_synced_grade,
            moodle_grade=moodle_grade,
        )
        info = TeacherRowMoodleInfo(
            mapped=True,
            moodle_user_id=moodle_uid,
            submission_status=sub_status,
            submitted_at=submitted_at,
            links=links,
            files=files,
            text_preview=text_preview,
            moodle_grade=moodle_grade,
            grader_url=grader_url,
            sync_status=sync_status,
        )
        enriched.append(row.model_copy(update={"moodle": info}))

    return True, None, enriched


async def push_session_grades_to_moodle(
    conn: DbConn,
    settings: Settings,
    user: CurrentUser,
    session_id: UUID,
    body: MoodlePushRequest,
    x_moodle_token: str | None,
) -> MoodlePushResponse:
    """Batch-push selected completed defense grades to Moodle and record sync state."""
    session = await sessions_repo.get_session_by_id(conn, session_id)
    if session is None:
        raise not_found("Defense session not found.", details={"session_id": str(session_id)})
    ensure_session_owner(user, session["teacher_id"])

    raw_course_id = session.get("moodle_course_id")
    if raw_course_id is None:
        raise bad_request("This stream is not linked to a Moodle course.")

    token, _ = await require_resolved_moodle_token(conn, settings, user.id, x_moodle_token)
    all_rows = await bookings_repo.list_session_table_rows(conn, session_id)
    rows_by_id = {row["id"]: row for row in all_rows}
    selected_rows = [rows_by_id[bid] for bid in body.booking_ids if bid in rows_by_id]

    assignment_ids = list(
        dict.fromkeys(
            int(row["moodle_assignment_id"])
            for row in selected_rows
            if row.get("moodle_assignment_id") is not None
        )
    )
    if not assignment_ids:
        skipped = [
            MoodleSyncSkippedItem(
                booking_id=row["id"],
                student_name=str(row["student_name"]),
                reason="Роботу не прив'язано до Moodle.",
            )
            for row in selected_rows
        ]
        return MoodlePushResponse(pushed_count=0, pushed_booking_ids=[], skipped=skipped)

    course_id = int(raw_course_id)
    client = MoodleClient(settings.moodle_base_url)
    enrolled_users, grades_by_assign = await asyncio.gather(
        client.get_enrolled_users(token, course_id),
        client.get_grades(token, assignment_ids),
    )
    email_to_uid = _build_email_to_moodle_uid(enrolled_users)

    skipped: list[MoodleSyncSkippedItem] = []
    batches: dict[int, list[tuple[UUID, float, dict[str, Any]]]] = defaultdict(list)

    for row in selected_rows:
        bid: UUID = row["id"]
        student_name = str(row["student_name"])
        if row["status"] != "completed" or row["grade"] is None:
            skipped.append(
                MoodleSyncSkippedItem(
                    booking_id=bid,
                    student_name=student_name,
                    reason="Пушаться лише захищені роботи з оцінкою.",
                )
            )
            continue

        raw_aid = row.get("moodle_assignment_id")
        if raw_aid is None:
            skipped.append(
                MoodleSyncSkippedItem(
                    booking_id=bid,
                    student_name=student_name,
                    reason="Роботу не прив'язано до Moodle.",
                )
            )
            continue

        moodle_uid = email_to_uid.get(str(row["student_email"]).strip().lower())
        if moodle_uid is None:
            skipped.append(
                MoodleSyncSkippedItem(
                    booking_id=bid,
                    student_name=student_name,
                    reason="Студента не знайдено в курсі Moodle за email.",
                )
            )
            continue

        aid = int(raw_aid)
        local_grade = float(row["grade"])
        synced_grade = (
            float(row["moodle_synced_grade"])
            if row.get("moodle_synced_grade") is not None
            else None
        )
        moodle_grade = grades_by_assign.get(aid, {}).get(moodle_uid)
        sync_status = compute_sync_status(
            mapped=True,
            status=str(row["status"]),
            local_grade=local_grade,
            synced_grade=synced_grade,
            moodle_grade=moodle_grade,
        )
        if sync_status == "conflict" and not body.overwrite_conflicts:
            skipped.append(
                MoodleSyncSkippedItem(
                    booking_id=bid,
                    student_name=student_name,
                    reason=f"Конфлікт: у Moodle вже стоїть оцінка {moodle_grade:g}.",
                )
            )
            continue

        entry: dict[str, Any] = {"userid": moodle_uid, "grade": local_grade}
        if body.include_comments:
            note = str(row.get("teacher_note") or "").strip()
            if note:
                entry["comment"] = note
        batches[aid].append((bid, local_grade, entry))

    pushed_records: list[tuple[UUID, float]] = []
    for aid, items in batches.items():
        try:
            await client.save_grades(token, aid, [entry for _, _, entry in items])
        except AppError as exc:
            if pushed_records:
                async with conn.transaction():
                    await bookings_repo.upsert_moodle_sync_records(conn, pushed_records)
                raise AppError(
                    code=exc.code,
                    message=(
                        f"{exc.message} (частково передано оцінок: {len(pushed_records)})."
                    ),
                    status_code=exc.status_code,
                    details={
                        **(exc.details or {}),
                        "failed_assignment_id": aid,
                        "pushed_booking_ids": [str(bid) for bid, _ in pushed_records],
                        "pushed_count": len(pushed_records),
                    },
                ) from exc
            raise
        pushed_records.extend((bid, grade) for bid, grade, _ in items)

    if pushed_records:
        async with conn.transaction():
            await bookings_repo.upsert_moodle_sync_records(conn, pushed_records)

    return MoodlePushResponse(
        pushed_count=len(pushed_records),
        pushed_booking_ids=[bid for bid, _ in pushed_records],
        skipped=skipped,
    )


async def pull_session_grades_from_moodle(
    conn: DbConn,
    settings: Settings,
    user: CurrentUser,
    session_id: UUID,
    body: MoodlePullRequest,
    x_moodle_token: str | None,
) -> MoodlePullResponse:
    """Pull grades from Moodle into defense_bookings and update sync markers atomically."""
    session = await sessions_repo.get_session_by_id(conn, session_id)
    if session is None:
        raise not_found("Defense session not found.", details={"session_id": str(session_id)})
    ensure_session_owner(user, session["teacher_id"])

    raw_course_id = session.get("moodle_course_id")
    if raw_course_id is None:
        raise bad_request("This stream is not linked to a Moodle course.")

    token, _ = await require_resolved_moodle_token(conn, settings, user.id, x_moodle_token)
    all_rows = await bookings_repo.list_session_table_rows(conn, session_id)
    rows_by_id = {row["id"]: row for row in all_rows}
    selected_rows = [rows_by_id[bid] for bid in body.booking_ids if bid in rows_by_id]

    assignment_ids = list(
        dict.fromkeys(
            int(row["moodle_assignment_id"])
            for row in selected_rows
            if row.get("moodle_assignment_id") is not None
        )
    )
    if not assignment_ids:
        skipped = [
            MoodleSyncSkippedItem(
                booking_id=row["id"],
                student_name=str(row["student_name"]),
                reason="Роботу не прив'язано до Moodle.",
            )
            for row in selected_rows
        ]
        return MoodlePullResponse(pulled_count=0, pulled_booking_ids=[], skipped=skipped)

    course_id = int(raw_course_id)
    client = MoodleClient(settings.moodle_base_url)
    enrolled_users, grades_by_assign = await asyncio.gather(
        client.get_enrolled_users(token, course_id),
        client.get_grades(token, assignment_ids),
    )
    email_to_uid = _build_email_to_moodle_uid(enrolled_users)

    skipped: list[MoodleSyncSkippedItem] = []
    to_apply: list[tuple[UUID, str, float]] = []

    for row in selected_rows:
        bid: UUID = row["id"]
        student_name = str(row["student_name"])
        raw_aid = row.get("moodle_assignment_id")
        if raw_aid is None:
            skipped.append(
                MoodleSyncSkippedItem(
                    booking_id=bid,
                    student_name=student_name,
                    reason="Роботу не прив'язано до Moodle.",
                )
            )
            continue
        moodle_uid = email_to_uid.get(str(row["student_email"]).strip().lower())
        if moodle_uid is None:
            skipped.append(
                MoodleSyncSkippedItem(
                    booking_id=bid,
                    student_name=student_name,
                    reason="Студента не знайдено в курсі Moodle за email.",
                )
            )
            continue
        moodle_grade = grades_by_assign.get(int(raw_aid), {}).get(moodle_uid)
        if moodle_grade is None:
            skipped.append(
                MoodleSyncSkippedItem(
                    booking_id=bid,
                    student_name=student_name,
                    reason="У Moodle ще немає виставленої оцінки.",
                )
            )
            continue
        upper_bound = float(row["max_grade"]) if row.get("max_grade") is not None else 9999.99
        if moodle_grade < 0.0 or moodle_grade > upper_bound:
            skipped.append(
                MoodleSyncSkippedItem(
                    booking_id=bid,
                    student_name=student_name,
                    reason="Оцінка в Moodle виходить за допустимі межі.",
                )
            )
            continue
        to_apply.append((bid, student_name, moodle_grade))

    sync_records: list[tuple[UUID, float]] = []
    if to_apply:
        now = datetime.now(UTC)
        try:
            async with conn.transaction():
                locked = await sessions_repo.lock_session_for_update(conn, session_id)
                if locked is None:
                    raise not_found(
                        "Defense session not found.",
                        details={"session_id": str(session_id)},
                    )
                ensure_session_owner(user, locked["teacher_id"])
                live_rows = await bookings_repo.get_session_bookings_by_ids(
                    conn,
                    session_id,
                    [bid for bid, _, _ in to_apply],
                )
                for bid, student_name, moodle_grade in to_apply:
                    live = live_rows.get(bid)
                    if live is None or live["status"] == "cancelled":
                        skipped.append(
                            MoodleSyncSkippedItem(
                                booking_id=bid,
                                student_name=student_name,
                                reason="Запис скасовано під час синхронізації.",
                            )
                        )
                        continue
                    updates: dict[str, Any] = {"grade": moodle_grade, "graded_at": now}
                    if live["status"] == "active":
                        updates["status"] = "completed"
                    await bookings_repo.update_booking(conn, bid, updates)
                    sync_records.append((bid, moodle_grade))
                if sync_records:
                    await bookings_repo.upsert_moodle_sync_records(conn, sync_records)
        except UniqueViolation as exc:
            raise conflict(
                "Conflict while applying grades from Moodle.",
                details={"session_id": str(session_id)},
            ) from exc

    return MoodlePullResponse(
        pulled_count=len(sync_records),
        pulled_booking_ids=[bid for bid, _ in sync_records],
        skipped=skipped,
    )


async def download_moodle_file(
    conn: DbConn,
    settings: Settings,
    user: CurrentUser,
    file_url: str,
    x_moodle_token: str | None,
) -> StreamingResponse:
    """SSRF-safe authenticated streaming proxy for Moodle submission files (never leaks token).

    Pooled connections use autocommit=True, so no idle-in-transaction slot is held while streaming.
    """
    clean_url = validate_moodle_file_url(file_url, settings.moodle_base_url)
    token, _ = await require_resolved_moodle_token(conn, settings, user.id, x_moodle_token)

    parsed = urlparse(clean_url)
    query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    query_params["token"] = token
    authed_url = urlunparse(parsed._replace(query=urlencode(query_params)))

    client = httpx.AsyncClient(follow_redirects=False, timeout=25.0)
    upstream: httpx.Response | None = None
    raw_ctype = "application/octet-stream"
    try:
        upstream = await client.send(client.build_request("GET", authed_url), stream=True)
        if upstream.status_code in (301, 302, 303, 307, 308):
            raise AppError(
                code=ErrorCode.MOODLE_UPSTREAM_ERROR,
                message="Unexpected redirect while fetching Moodle file.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )
        if upstream.status_code != 200:
            raise AppError(
                code=ErrorCode.MOODLE_UPSTREAM_ERROR,
                message="Failed to download submission file from Moodle.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        raw_length = upstream.headers.get("content-length")
        if raw_length and raw_length.isdigit() and int(raw_length) > _MAX_FILE_BYTES:
            raise AppError(
                code=ErrorCode.MOODLE_UPSTREAM_ERROR,
                message="Submission file exceeds the 25 MB proxy limit.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        raw_ctype = (
            upstream.headers.get("content-type") or "application/octet-stream"
        ).split(";")[0].strip() or "application/octet-stream"
    except httpx.HTTPError as exc:
        try:
            if upstream is not None:
                await upstream.aclose()
        finally:
            await client.aclose()
        raise AppError(
            code=ErrorCode.MOODLE_UPSTREAM_ERROR,
            message="Failed to download submission file from Moodle.",
            status_code=status.HTTP_502_BAD_GATEWAY,
        ) from exc
    except BaseException:
        try:
            if upstream is not None:
                await upstream.aclose()
        finally:
            await client.aclose()
        raise

    safe_ctype = (
        "application/octet-stream"
        if any(tok in raw_ctype.lower() for tok in _ACTIVE_MIME_SUBSTRINGS)
        else raw_ctype
    )
    filename = _sanitize_download_filename(unquote(Path(parsed.path).name))
    assert upstream is not None

    async def _iter_stream() -> AsyncIterator[bytes]:
        total = 0
        try:
            async for chunk in upstream.aiter_bytes():
                total += len(chunk)
                if total > _MAX_FILE_BYTES:
                    logger.warning(
                        "Aborting Moodle file stream exceeding %d bytes (filename=%s)",
                        _MAX_FILE_BYTES,
                        filename,
                    )
                    raise RuntimeError("Submission file exceeds the 25 MB proxy limit.")
                yield chunk
        finally:
            try:
                await upstream.aclose()
            finally:
                await client.aclose()

    return StreamingResponse(
        _iter_stream(),
        media_type=safe_ctype,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )
