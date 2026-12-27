"""Moodle CSV parser (pure, format-only) and transactional batch roster importer."""

import csv
import io
import re
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection

from app.infra.auth import CurrentUser, is_email_domain_allowed
from app.infra.config import Settings
from app.infra.errors import ErrorCode, bad_request, forbidden
from app.infra.permissions import Permission, get_accessible_group_ids, has_permission
from app.modules.groups.repositories import (
    groups as groups_repo,
)
from app.modules.groups.repositories import (
    roster as roster_repo,
)
from app.modules.groups.schemas import (
    CsvDetectedGroup,
    CsvImportResponse,
    CsvRowAction,
    CsvRowIssue,
    CsvRowPreview,
)

MAX_CSV_BYTES = 1_048_576  # 1 MB
MAX_CSV_ROWS = 500
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")

MAPPING_CREATE = "__create__"
MAPPING_SKIP = "__skip__"


@dataclass(frozen=True, slots=True)
class ParsedStudentRow:
    """Format-agnostic student row produced by any roster parser (CSV, XML, XLSX, etc.)."""

    row_number: int
    email: str
    full_name: str
    raw_group: str
    group_names: tuple[str, ...]


def _clean_text(value: str | None, *, max_len: int = 200) -> str:
    if not value:
        return ""
    cleaned = _CONTROL_CHARS_RE.sub(" ", value).strip()
    return cleaned[:max_len]


def _is_valid_email_format(email: str) -> bool:
    if len(email) > 254 or any(ch.isspace() for ch in email):
        return False
    parts = email.split("@")
    return len(parts) == 2 and bool(parts[0]) and bool(parts[1]) and "." in parts[1]


def _find_header(headers_map: dict[str, str], candidates: tuple[str, ...]) -> str | None:
    for key in candidates:
        if key in headers_map:
            return headers_map[key]
    return None


def parse_moodle_csv(
    raw_bytes: bytes,
    *,
    require_groups_column: bool = False,
) -> list[ParsedStudentRow]:
    """Parse raw UTF-8 (BOM-safe) KSE Moodle CSV bytes into ParsedStudentRow items."""
    if not raw_bytes:
        raise bad_request("CSV-файл порожній.")
    if len(raw_bytes) > MAX_CSV_BYTES:
        raise bad_request("Файл завеликий (максимум 1 МБ).")
    if b"\x00" in raw_bytes or raw_bytes.startswith(b"PK\x03\x04"):
        raise bad_request("Непідтримуваний бінарний формат. Завантажте CSV-файл (UTF-8).")

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise bad_request(
            "Не вдалося прочитати файл як UTF-8. Експортуйте CSV у кодуванні UTF-8."
        ) from exc

    reader = csv.DictReader(io.StringIO(text, newline=""))
    if not reader.fieldnames:
        raise bad_request("У CSV-файлі відсутній рядок заголовків.")

    headers_map = {
        _clean_text(name, max_len=100).lower(): name for name in reader.fieldnames if name
    }
    email_col = _find_header(headers_map, ("email address", "email"))
    first_col = _find_header(headers_map, ("first name", "firstname"))
    last_col = _find_header(headers_map, ("last name", "lastname"))
    full_col = _find_header(headers_map, ("full name", "name"))
    groups_col = _find_header(headers_map, ("groups", "group"))

    if email_col is None:
        raise bad_request("У CSV відсутня обовʼязкова колонка «Email address».")
    if require_groups_column and groups_col is None:
        raise bad_request(
            "Для імпорту на потік у CSV має бути колонка «Groups»."
        )

    rows: list[ParsedStudentRow] = []
    for row_number, raw_row in enumerate(reader, start=2):
        # Skip completely empty lines
        if not any((v or "").strip() for v in raw_row.values() if isinstance(v, str)):
            continue
        if len(rows) >= MAX_CSV_ROWS:
            raise bad_request(
                f"У файлі забагато рядків (максимум {MAX_CSV_ROWS} студентів за один імпорт)."
            )

        email = _clean_text(raw_row.get(email_col), max_len=254).lower()
        first = _clean_text(raw_row.get(first_col), max_len=100) if first_col else ""
        last = _clean_text(raw_row.get(last_col), max_len=100) if last_col else ""
        combined = f"{first} {last}".strip()
        if not combined and full_col:
            combined = _clean_text(raw_row.get(full_col), max_len=200)
        full_name = combined[:200]

        raw_group = _clean_text(raw_row.get(groups_col), max_len=250) if groups_col else ""
        group_names_list: list[str] = []
        seen_groups: set[str] = set()
        for part in raw_group.split(","):
            cleaned_part = _clean_text(part, max_len=100)
            key = cleaned_part.lower()
            if cleaned_part and key not in seen_groups:
                seen_groups.add(key)
                group_names_list.append(cleaned_part)

        rows.append(
            ParsedStudentRow(
                row_number=row_number,
                email=email,
                full_name=full_name,
                raw_group=raw_group,
                group_names=tuple(group_names_list),
            )
        )

    if not rows:
        raise bad_request("У CSV-файлі немає жодного рядка зі студентами.")
    return rows


@dataclass(slots=True)
class _ResolvedGroup:
    action: str  # matched | mapped | create | skip | unmapped
    group_id: UUID | None
    group_name: str | None


@dataclass(slots=True)
class _PlannedRow:
    row: ParsedStudentRow
    target_group_key: str | None  # csv_name lower for pending __create__, else None
    target_group_id: UUID | None
    target_group_name: str
    action: CsvRowAction
    note: str | None
    existing_profile: dict[str, Any] | None


async def _resolve_stream_groups(
    conn: AsyncConnection[dict[str, Any]],
    actor: CurrentUser,
    rows: list[ParsedStudentRow],
    stream_groups: list[dict[str, Any]],
    accessible_group_ids: set[UUID] | None,
    group_mapping: dict[str, str],
) -> tuple[list[CsvDetectedGroup], dict[str, _ResolvedGroup]]:
    groups_by_id: dict[UUID, dict[str, Any]] = {g["id"]: g for g in stream_groups}
    groups_by_lower_name: dict[str, dict[str, Any]] = {
        str(g["name"]).strip().lower(): g for g in stream_groups
    }
    normalized_mapping = {
        _clean_text(k, max_len=100).lower(): v.strip()
        for k, v in group_mapping.items()
        if _clean_text(k, max_len=100)
    }

    counts: dict[str, int] = {}
    display_names: dict[str, str] = {}
    for row in rows:
        if len(row.group_names) == 1:
            name = row.group_names[0]
            key = name.lower()
            counts[key] = counts.get(key, 0) + 1
            display_names.setdefault(key, name)

    detected: list[CsvDetectedGroup] = []
    resolved: dict[str, _ResolvedGroup] = {}

    for key in sorted(counts):
        csv_name = display_names[key]
        students_count = counts[key]
        explicit = normalized_mapping.get(key)

        if explicit == MAPPING_SKIP:
            resolved[key] = _ResolvedGroup(action="skip", group_id=None, group_name=None)
            detected.append(
                CsvDetectedGroup(
                    csv_name=csv_name,
                    students_count=students_count,
                    matched_group_id=None,
                    matched_group_name=None,
                    action="skip",
                )
            )
            continue

        if explicit == MAPPING_CREATE:
            if not has_permission(actor.role, Permission.CSV_CREATE_GROUPS):
                raise forbidden(
                    "Недостатньо прав для створення груп під час CSV-імпорту.",
                    code=ErrorCode.FORBIDDEN_ROLE,
                )
            existing_match = groups_by_lower_name.get(key)
            if existing_match is not None:
                gid: UUID = existing_match["id"]
                if accessible_group_ids is not None and gid not in accessible_group_ids:
                    raise forbidden(
                        f"Група «{existing_match['name']}» вже існує, але поза вашим доступом.",
                        code=ErrorCode.FORBIDDEN_ROLE,
                    )
                resolved[key] = _ResolvedGroup(
                    action="matched",
                    group_id=gid,
                    group_name=str(existing_match["name"]),
                )
                detected.append(
                    CsvDetectedGroup(
                        csv_name=csv_name,
                        students_count=students_count,
                        matched_group_id=gid,
                        matched_group_name=str(existing_match["name"]),
                        action="matched",
                    )
                )
                continue

            resolved[key] = _ResolvedGroup(action="create", group_id=None, group_name=csv_name)
            detected.append(
                CsvDetectedGroup(
                    csv_name=csv_name,
                    students_count=students_count,
                    matched_group_id=None,
                    matched_group_name=csv_name,
                    action="create",
                )
            )
            continue

        if explicit:
            try:
                target_id = UUID(explicit)
            except ValueError as exc:
                raise bad_request(
                    f"Некоректний ID групи у мапінгу для «{csv_name}»."
                ) from exc
            target_group = groups_by_id.get(target_id)
            if target_group is None:
                raise bad_request(
                    f"Група з мапінгу для «{csv_name}» не належить цьому потоку."
                )
            if accessible_group_ids is not None and target_id not in accessible_group_ids:
                raise forbidden(
                    f"Немає доступу до групи «{target_group['name']}».",
                    code=ErrorCode.FORBIDDEN_ROLE,
                )
            resolved[key] = _ResolvedGroup(
                action="mapped",
                group_id=target_id,
                group_name=str(target_group["name"]),
            )
            detected.append(
                CsvDetectedGroup(
                    csv_name=csv_name,
                    students_count=students_count,
                    matched_group_id=target_id,
                    matched_group_name=str(target_group["name"]),
                    action="mapped",
                )
            )
            continue

        auto_match = groups_by_lower_name.get(key)
        if auto_match is not None:
            gid = auto_match["id"]
            if accessible_group_ids is not None and gid not in accessible_group_ids:
                resolved[key] = _ResolvedGroup(action="unmapped", group_id=None, group_name=None)
                detected.append(
                    CsvDetectedGroup(
                        csv_name=csv_name,
                        students_count=students_count,
                        matched_group_id=None,
                        matched_group_name=None,
                        action="unmapped",
                    )
                )
                continue
            resolved[key] = _ResolvedGroup(
                action="matched",
                group_id=gid,
                group_name=str(auto_match["name"]),
            )
            detected.append(
                CsvDetectedGroup(
                    csv_name=csv_name,
                    students_count=students_count,
                    matched_group_id=gid,
                    matched_group_name=str(auto_match["name"]),
                    action="matched",
                )
            )
        else:
            resolved[key] = _ResolvedGroup(action="unmapped", group_id=None, group_name=None)
            detected.append(
                CsvDetectedGroup(
                    csv_name=csv_name,
                    students_count=students_count,
                    matched_group_id=None,
                    matched_group_name=None,
                    action="unmapped",
                )
            )

    return detected, resolved


async def import_roster(
    conn: AsyncConnection[dict[str, Any]],
    actor: CurrentUser,
    settings: Settings,
    rows: list[ParsedStudentRow],
    *,
    stream_id: UUID,
    fixed_group_id: UUID | None = None,
    group_mapping: dict[str, str] | None = None,
    dry_run: bool = True,
) -> CsvImportResponse:
    """Validate, preview (dry_run), or atomically batch-import parsed student rows."""
    stream_groups = await groups_repo.list_stream_groups_minimal(conn, stream_id)
    stream_group_ids = {g["id"] for g in stream_groups}
    groups_name_by_id = {g["id"]: str(g["name"]) for g in stream_groups}
    accessible_group_ids = await get_accessible_group_ids(conn, actor, "students_manage")

    detected_groups: list[CsvDetectedGroup] = []
    resolved_groups: dict[str, _ResolvedGroup] = {}
    if fixed_group_id is None:
        detected_groups, resolved_groups = await _resolve_stream_groups(
            conn,
            actor,
            rows,
            stream_groups,
            accessible_group_ids,
            group_mapping or {},
        )

    valid_format_emails = list(
        dict.fromkeys(r.email for r in rows if _is_valid_email_format(r.email))
    )
    non_domain_emails = [
        e
        for e in valid_format_emails
        if not is_email_domain_allowed(e, settings.allowed_email_domain)
    ]

    profiles_map = await roster_repo.get_profiles_by_emails(conn, valid_format_emails)
    preassigned_map = await roster_repo.get_preassigned_by_emails(conn, valid_format_emails)
    whitelisted = await roster_repo.get_whitelisted_emails(conn, non_domain_emails)

    has_any_group_values = any(bool(r.group_names) for r in rows)
    fixed_group_name = (
        groups_name_by_id.get(fixed_group_id, "") if fixed_group_id is not None else ""
    )

    issues: list[CsvRowIssue] = []
    planned: list[_PlannedRow] = []
    seen_emails: set[str] = set()
    created_count = 0
    updated_count = 0
    unchanged_count = 0

    for row in rows:
        if not _is_valid_email_format(row.email):
            issues.append(
                CsvRowIssue(
                    row_number=row.row_number,
                    email=row.email,
                    full_name=row.full_name,
                    raw_group=row.raw_group,
                    code="INVALID_EMAIL",
                    message="Некоректний email",
                )
            )
            continue

        if row.email in seen_emails:
            issues.append(
                CsvRowIssue(
                    row_number=row.row_number,
                    email=row.email,
                    full_name=row.full_name,
                    raw_group=row.raw_group,
                    code="DUPLICATE_IN_CSV",
                    message="Дублікат у файлі",
                )
            )
            continue
        seen_emails.add(row.email)

        existing_profile = profiles_map.get(row.email)
        existing_preassigned = preassigned_map.get(row.email)

        if existing_profile is not None and existing_profile["role"] != "student":
            issues.append(
                CsvRowIssue(
                    row_number=row.row_number,
                    email=row.email,
                    full_name=row.full_name,
                    raw_group=row.raw_group,
                    code="NON_STUDENT_ACCOUNT",
                    message=f"Роль «{existing_profile['role']}» — пропущено",
                )
            )
            continue

        if fixed_group_id is not None and has_any_group_values:
            if len(row.group_names) == 0:
                issues.append(
                    CsvRowIssue(
                        row_number=row.row_number,
                        email=row.email,
                        full_name=row.full_name,
                        raw_group=row.raw_group,
                        code="MISSING_GROUP",
                        message="Порожня колонка Groups",
                    )
                )
                continue
            if len(row.group_names) > 1:
                issues.append(
                    CsvRowIssue(
                        row_number=row.row_number,
                        email=row.email,
                        full_name=row.full_name,
                        raw_group=row.raw_group,
                        code="MULTIPLE_GROUPS",
                        message="Кілька груп у клітинці",
                    )
                )
                continue
            if row.group_names[0].strip().lower() != fixed_group_name.strip().lower():
                issues.append(
                    CsvRowIssue(
                        row_number=row.row_number,
                        email=row.email,
                        full_name=row.full_name,
                        raw_group=row.raw_group,
                        code="GROUP_MISMATCH",
                        message=f"Інша група в CSV («{row.group_names[0]}»)",
                    )
                )
                continue

        if not is_email_domain_allowed(row.email, settings.allowed_email_domain):
            if row.email not in whitelisted:
                issues.append(
                    CsvRowIssue(
                        row_number=row.row_number,
                        email=row.email,
                        full_name=row.full_name,
                        raw_group=row.raw_group,
                        code="DISALLOWED_DOMAIN",
                        message=f"Поза @{settings.allowed_email_domain}, немає в Whitelist",
                    )
                )
                continue

        target_group_id: UUID | None = None
        target_group_key: str | None = None
        target_group_name = ""

        if fixed_group_id is not None:
            target_group_id = fixed_group_id
            target_group_name = fixed_group_name
        else:
            if len(row.group_names) == 0:
                issues.append(
                    CsvRowIssue(
                        row_number=row.row_number,
                        email=row.email,
                        full_name=row.full_name,
                        raw_group=row.raw_group,
                        code="MISSING_GROUP",
                        message="Порожня колонка Groups",
                    )
                )
                continue
            if len(row.group_names) > 1:
                issues.append(
                    CsvRowIssue(
                        row_number=row.row_number,
                        email=row.email,
                        full_name=row.full_name,
                        raw_group=row.raw_group,
                        code="MULTIPLE_GROUPS",
                        message="Кілька груп у клітинці",
                    )
                )
                continue

            gkey = row.group_names[0].lower()
            rg = resolved_groups[gkey]
            if rg.action == "skip":
                issues.append(
                    CsvRowIssue(
                        row_number=row.row_number,
                        email=row.email,
                        full_name=row.full_name,
                        raw_group=row.raw_group,
                        code="UNMAPPED_GROUP",
                        message="Групу пропущено",
                    )
                )
                continue
            if rg.action == "unmapped":
                issues.append(
                    CsvRowIssue(
                        row_number=row.row_number,
                        email=row.email,
                        full_name=row.full_name,
                        raw_group=row.raw_group,
                        code="UNMAPPED_GROUP",
                        message="Немає відповідної групи",
                    )
                )
                continue
            if rg.action == "create":
                target_group_key = gkey
                target_group_name = rg.group_name or row.group_names[0]
            else:
                target_group_id = rg.group_id
                target_group_name = rg.group_name or row.group_names[0]

        cur_profile_group: UUID | None = (
            existing_profile["group_id"] if existing_profile is not None else None
        )
        cur_pre_group: UUID | None = (
            existing_preassigned["group_id"] if existing_preassigned is not None else None
        )

        # Cross-stream / out-of-scope check
        foreign_groups = {
            gid
            for gid in (cur_profile_group, cur_pre_group)
            if gid is not None and gid not in stream_group_ids
        }
        out_of_scope_groups = (
            {
                gid
                for gid in (cur_profile_group, cur_pre_group)
                if gid is not None and gid not in accessible_group_ids
            }
            if accessible_group_ids is not None
            else set()
        )
        if out_of_scope_groups:
            issues.append(
                CsvRowIssue(
                    row_number=row.row_number,
                    email=row.email,
                    full_name=row.full_name,
                    raw_group=row.raw_group,
                    code="FOREIGN_STREAM",
                    message="Належить до іншого потоку",
                )
            )
            continue

        if foreign_groups:
            note: str | None = "Переїде з іншого потоку"
        elif target_group_id is not None and any(
            gid is not None and gid != target_group_id
            for gid in (cur_profile_group, cur_pre_group)
        ):
            note = "Переїде з іншої групи"
        else:
            note = None

        # Classify row action
        if target_group_key is not None:
            has_existing = existing_profile is not None or existing_preassigned is not None
            action: CsvRowAction = "update" if has_existing else "create"
        else:
            same_profile = existing_profile is None or cur_profile_group == target_group_id
            same_pre = existing_preassigned is not None and cur_pre_group == target_group_id
            if same_profile and same_pre:
                action = "unchanged"
            elif existing_profile is None and existing_preassigned is None:
                action = "create"
            else:
                action = "update"

        if action == "create":
            created_count += 1
        elif action == "update":
            updated_count += 1
        else:
            unchanged_count += 1

        planned.append(
            _PlannedRow(
                row=row,
                target_group_key=target_group_key,
                target_group_id=target_group_id,
                target_group_name=target_group_name,
                action=action,
                note=note,
                existing_profile=existing_profile,
            )
        )

    created_groups: list[str] = []
    if not dry_run and planned:
        teacher_link_id = actor.id if actor.role == "teacher" else None
        needed_create_keys = {
            item.target_group_key for item in planned if item.target_group_key is not None
        }
        async with conn.transaction():
            created_group_ids: dict[str, UUID] = {}
            for dg in detected_groups:
                if dg.action == "create" and dg.csv_name.lower() in needed_create_keys:
                    gid, was_created = await groups_repo.create_group_if_missing(
                        conn,
                        stream_id=stream_id,
                        name=dg.csv_name,
                        teacher_id=teacher_link_id,
                    )
                    created_group_ids[dg.csv_name.lower()] = gid
                    if was_created:
                        created_groups.append(dg.csv_name)

            preassigned_rows: list[tuple[str, str, UUID]] = []
            profile_rows: list[tuple[UUID, UUID, str]] = []
            for item in planned:
                gid = (
                    created_group_ids[item.target_group_key]
                    if item.target_group_key is not None
                    else item.target_group_id
                )
                assert gid is not None
                if item.action == "unchanged":
                    continue
                preassigned_rows.append((item.row.email, item.row.full_name, gid))
                if item.existing_profile is not None:
                    profile_rows.append((item.existing_profile["id"], gid, item.row.full_name))

            await roster_repo.bulk_upsert_preassigned_students(conn, preassigned_rows)
            await roster_repo.bulk_assign_profiles_to_groups(conn, profile_rows)

    preview_rows = (
        [
            CsvRowPreview(
                row_number=item.row.row_number,
                email=item.row.email,
                full_name=item.row.full_name,
                target_group_name=item.target_group_name,
                action=item.action,
                note=item.note,
            )
            for item in planned
        ]
        if dry_run
        else []
    )

    return CsvImportResponse(
        dry_run=dry_run,
        total_rows=len(rows),
        valid_rows=len(planned),
        created_count=created_count,
        updated_count=updated_count,
        unchanged_count=unchanged_count,
        skipped_count=len(issues),
        created_groups=created_groups,
        detected_groups=detected_groups,
        issues=issues,
        preview_rows=preview_rows,
    )
