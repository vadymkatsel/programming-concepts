"""Async Moodle Web Services client wrapper and token resolution helpers.

Security invariant: Moodle tokens MUST NEVER be logged, serialized into error details,
or persisted without explicit opt-in consent and server-side Fernet encryption.
"""

import html
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

import httpx
from fastapi import status

from app.infra.config import Settings
from app.infra.crypto import decrypt_secret
from app.infra.db import DbConn
from app.infra.errors import AppError, ErrorCode

MoodleTokenSource = Literal["header", "saved", "none"]
ActiveMoodleTokenSource = Literal["header", "saved"]


def require_moodle_token(x_moodle_token: str | None) -> str:
    """Validate that a non-empty X-Moodle-Token header value was provided."""
    token = (x_moodle_token or "").strip()
    if not token:
        raise AppError(
            code=ErrorCode.MOODLE_TOKEN_REQUIRED,
            message="Moodle token is required in the X-Moodle-Token header.",
            status_code=status.HTTP_424_FAILED_DEPENDENCY,
        )
    return token


async def resolve_moodle_token(
    conn: DbConn,
    settings: Settings,
    user_id: UUID,
    x_moodle_token: str | None,
) -> tuple[str | None, MoodleTokenSource]:
    """Resolve Moodle token preferring X-Moodle-Token header over saved encrypted DB token."""
    header_token = (x_moodle_token or "").strip()
    if header_token:
        return header_token, "header"

    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT encrypted_token FROM public.teacher_moodle_credentials WHERE teacher_id = %s",
            (user_id,),
        )
        row = await cur.fetchone()

    if row is None or not settings.moodle_token_encryption_key.strip():
        return None, "none"

    decrypted = decrypt_secret(str(row["encrypted_token"]), settings.moodle_token_encryption_key)
    return decrypted, "saved"


async def require_resolved_moodle_token(
    conn: DbConn,
    settings: Settings,
    user_id: UUID,
    x_moodle_token: str | None,
) -> tuple[str, ActiveMoodleTokenSource]:
    """Resolve an active Moodle token or raise 424 MOODLE_TOKEN_REQUIRED."""
    token, source = await resolve_moodle_token(conn, settings, user_id, x_moodle_token)
    if token is None or source == "none":
        raise AppError(
            code=ErrorCode.MOODLE_TOKEN_REQUIRED,
            message=(
                "Moodle token is required. Provide X-Moodle-Token or save a token in your profile."
            ),
            status_code=status.HTTP_424_FAILED_DEPENDENCY,
        )
    return token, source


def _parse_max_grade(raw_grade: Any) -> float:
    try:
        value = float(raw_grade)
    except (TypeError, ValueError):
        return 100.0
    return value if value > 0 else 100.0


def _parse_unix_utc(raw_ts: Any) -> datetime | None:
    try:
        ts = int(raw_ts or 0)
    except (TypeError, ValueError):
        return None
    if ts <= 0:
        return None
    return datetime.fromtimestamp(ts, tz=UTC)


class MoodleClient:
    """Async httpx wrapper for KSE Moodle REST Web Services."""

    def __init__(
        self,
        base_url: str,
        timeout_seconds: float = 20.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._endpoint = f"{base_url.rstrip('/')}/webservice/rest/server.php"
        self._timeout = timeout_seconds
        self._transport = transport

    async def call_function(
        self,
        wsfunction: str,
        token: str,
        params: dict[str, Any] | None = None,
    ) -> Any:
        """Invoke a Moodle Web Service function without ever logging or leaking the token."""
        payload: dict[str, Any] = {
            "wstoken": token,
            "wsfunction": wsfunction,
            "moodlewsrestformat": "json",
        }
        if params:
            payload.update(params)

        try:
            async with httpx.AsyncClient(
                timeout=self._timeout,
                transport=self._transport,
            ) as client:
                response = await client.post(self._endpoint, data=payload)
                response.raise_for_status()
                data = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise AppError(
                code=ErrorCode.MOODLE_UPSTREAM_ERROR,
                message="Failed to communicate with Moodle API.",
                status_code=status.HTTP_502_BAD_GATEWAY,
                details={"wsfunction": wsfunction},
            ) from exc

        if isinstance(data, dict) and data.get("exception"):
            errorcode = data.get("errorcode")
            raw_message = str(data.get("message") or "Moodle API returned an error.")
            raise AppError(
                code=ErrorCode.MOODLE_UPSTREAM_ERROR,
                message=raw_message,
                status_code=status.HTTP_502_BAD_GATEWAY,
                details={
                    "wsfunction": wsfunction,
                    "moodle_errorcode": errorcode,
                },
            )

        return data

    async def get_site_info(self, token: str) -> dict[str, Any]:
        """Verify token validity and fetch basic Moodle account metadata."""
        raw = await self.call_function("core_webservice_get_site_info", token)
        if not isinstance(raw, dict) or raw.get("userid") is None:
            raise AppError(
                code=ErrorCode.MOODLE_UPSTREAM_ERROR,
                message="Unexpected response from Moodle site info endpoint.",
                status_code=status.HTTP_502_BAD_GATEWAY,
                details={"wsfunction": "core_webservice_get_site_info"},
            )
        return {
            "moodle_user_id": int(raw["userid"]),
            "fullname": str(raw.get("fullname") or ""),
            "username": str(raw.get("username") or ""),
            "sitename": str(raw.get("sitename") or ""),
        }

    async def get_user_courses(self, token: str, moodle_user_id: int) -> list[dict[str, Any]]:
        """Fetch courses accessible to the given Moodle user ID."""
        raw = await self.call_function(
            "core_enrol_get_users_courses",
            token,
            {"userid": int(moodle_user_id)},
        )
        if not isinstance(raw, list):
            return []
        courses: list[dict[str, Any]] = []
        for item in raw:
            if not isinstance(item, dict) or item.get("id") is None:
                continue
            courses.append(
                {
                    "id": int(item["id"]),
                    "shortname": str(item.get("shortname") or ""),
                    "fullname": str(item.get("fullname") or ""),
                    "visible": bool(item.get("visible", 1)),
                }
            )
        return courses

    async def get_course_assignments(self, token: str, course_id: int) -> list[dict[str, Any]]:
        """Fetch normalized assignment activities (`mod_assign`) for a Moodle course."""
        raw = await self.call_function(
            "mod_assign_get_assignments",
            token,
            {"courseids[0]": int(course_id)},
        )
        if not isinstance(raw, dict):
            return []
        result: list[dict[str, Any]] = []
        for course_obj in raw.get("courses", []) or []:
            if not isinstance(course_obj, dict):
                continue
            for item in course_obj.get("assignments", []) or []:
                if not isinstance(item, dict) or item.get("id") is None:
                    continue
                result.append(
                    {
                        "id": int(item["id"]),
                        "cmid": int(item.get("cmid") or 0),
                        "name": str(item.get("name") or ""),
                        "max_grade": _parse_max_grade(item.get("grade")),
                        "duedate": _parse_unix_utc(item.get("duedate")),
                    }
                )
        return result

    async def get_course_groups(self, token: str, course_id: int) -> list[dict[str, Any]]:
        """Fetch course groups from Moodle."""
        raw = await self.call_function(
            "core_group_get_course_groups",
            token,
            {"courseid": int(course_id)},
        )
        return [item for item in raw if isinstance(item, dict)] if isinstance(raw, list) else []

    async def get_enrolled_users(self, token: str, course_id: int) -> list[dict[str, Any]]:
        """Fetch enrolled users (including roles/groups/email) for a Moodle course."""
        raw = await self.call_function(
            "core_enrol_get_enrolled_users",
            token,
            {"courseid": int(course_id)},
        )
        return [item for item in raw if isinstance(item, dict)] if isinstance(raw, list) else []

    async def get_submissions(
        self,
        token: str,
        assignment_ids: list[int],
    ) -> dict[int, list[dict[str, Any]]]:
        """Batch-fetch Moodle submissions keyed by assignment ID."""
        unique_ids = list(dict.fromkeys(int(aid) for aid in assignment_ids))
        if not unique_ids:
            return {}
        params = {f"assignmentids[{idx}]": aid for idx, aid in enumerate(unique_ids)}
        raw = await self.call_function("mod_assign_get_submissions", token, params)
        if not isinstance(raw, dict):
            return {}
        result: dict[int, list[dict[str, Any]]] = {}
        for assign_obj in raw.get("assignments", []) or []:
            if not isinstance(assign_obj, dict) or assign_obj.get("assignmentid") is None:
                continue
            aid = int(assign_obj["assignmentid"])
            subs = assign_obj.get("submissions", []) or []
            result[aid] = [s for s in subs if isinstance(s, dict)]
        return result

    async def get_grades(
        self,
        token: str,
        assignment_ids: list[int],
    ) -> dict[int, dict[int, float]]:
        """Batch-fetch latest numeric grades (>= 0) keyed by assignment_id -> userid -> grade."""
        unique_ids = list(dict.fromkeys(int(aid) for aid in assignment_ids))
        if not unique_ids:
            return {}
        params = {f"assignmentids[{idx}]": aid for idx, aid in enumerate(unique_ids)}
        raw = await self.call_function("mod_assign_get_grades", token, params)
        if not isinstance(raw, dict):
            return {}

        result: dict[int, dict[int, float]] = {}
        for assign_obj in raw.get("assignments", []) or []:
            if not isinstance(assign_obj, dict) or assign_obj.get("assignmentid") is None:
                continue
            aid = int(assign_obj["assignmentid"])
            latest_by_uid: dict[int, tuple[int, int, int, float]] = {}
            for grade_row in assign_obj.get("grades", []) or []:
                if not isinstance(grade_row, dict) or grade_row.get("userid") is None:
                    continue
                try:
                    uid = int(grade_row["userid"])
                    val = float(grade_row.get("grade"))
                except (TypeError, ValueError):
                    continue
                key = (
                    int(grade_row.get("attemptnumber") or 0),
                    int(grade_row.get("timemodified") or 0),
                    int(grade_row.get("id") or 0),
                )
                prev = latest_by_uid.get(uid)
                if prev is None or key >= prev[:3]:
                    latest_by_uid[uid] = (*key, val)
            result[aid] = {uid: rec[3] for uid, rec in latest_by_uid.items() if rec[3] >= 0.0}
        return result

    async def save_grades(
        self,
        token: str,
        assignment_id: int,
        grades: list[dict[str, Any]],
    ) -> None:
        """Batch-save numeric grades for one Moodle assignment via mod_assign_save_grades."""
        if not grades:
            return
        params: dict[str, Any] = {
            "assignmentid": int(assignment_id),
            "applytoall": 0,
        }
        for idx, item in enumerate(grades):
            params[f"grades[{idx}][userid]"] = int(item["userid"])
            params[f"grades[{idx}][grade]"] = float(item["grade"])
            params[f"grades[{idx}][attemptnumber]"] = -1
            params[f"grades[{idx}][addattempt]"] = 0
            params[f"grades[{idx}][workflowstate]"] = ""
            comment = str(item.get("comment") or "").strip()
            if comment:
                safe_html = "<p>" + html.escape(comment).replace("\n", "<br>") + "</p>"
                comment_key = f"grades[{idx}][plugindata][assignfeedbackcomments_editor]"
                params[f"{comment_key}[text]"] = safe_html
                params[f"{comment_key}[format]"] = 1
        await self.call_function("mod_assign_save_grades", token, params)
