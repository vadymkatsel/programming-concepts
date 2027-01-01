"""Business logic and transaction boundaries for streams, assignments, and groups."""

import json
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.errors import ForeignKeyViolation, UniqueViolation

from app.infra.auth import CurrentUser, is_email_domain_allowed
from app.infra.config import Settings
from app.infra.errors import ErrorCode, bad_request, conflict, forbidden, not_found
from app.infra.moodle import MoodleClient, require_resolved_moodle_token
from app.infra.permissions import (
    ensure_can_manage_student,
    ensure_group_access,
    ensure_stream_access,
    get_accessible_group_ids,
    get_teacher_stream_ids,
)
from app.modules.groups.repositories import (
    assignments as assignments_repo,
)
from app.modules.groups.repositories import (
    groups as groups_repo,
)
from app.modules.groups.repositories import (
    roster as roster_repo,
)
from app.modules.groups.repositories import (
    streams as streams_repo,
)
from app.modules.groups.roster_import.csv_parser import parse_moodle_csv
from app.modules.groups.roster_import.engine import import_roster
from app.modules.groups.roster_import.moodle_parser import parse_moodle_enrolled_users
from app.modules.groups.schemas import (
    BulkDetachRequest,
    BulkDetachResponse,
    CsvImportResponse,
    GroupCreateRequest,
    GroupDetailResponse,
    GroupStudentResponse,
    GroupStudentStatus,
    GroupStudentUpsertRequest,
    GroupUpdateRequest,
    MoodleAssignmentSyncRequest,
    MoodleAssignmentSyncResponse,
    MoodleRosterImportRequest,
    StreamAssignmentCreateRequest,
    StreamAssignmentResponse,
    StreamAssignmentUpdateRequest,
    StreamCreateRequest,
    StreamResponse,
    StreamUpdateRequest,
)


def _normalize_email(raw_email: str) -> str:
    email = raw_email.strip().lower()
    parts = email.split("@")
    if len(parts) != 2 or not parts[0] or not parts[1] or "." not in parts[1]:
        raise bad_request("Invalid email address format.")
    return email


async def list_streams_for_user(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    *,
    include_archived: bool,
) -> list[StreamResponse]:
    allowed_stream_ids = (
        None if user.role == "superadmin" else await get_teacher_stream_ids(conn, user.id)
    )
    return await streams_repo.list_streams(
        conn,
        include_archived=include_archived,
        allowed_stream_ids=allowed_stream_ids,
    )


async def create_stream(
    conn: AsyncConnection[dict[str, Any]],
    body: StreamCreateRequest,
) -> StreamResponse:
    try:
        return await streams_repo.create_stream(
            conn,
            code=body.code,
            name=body.name,
            academic_term=body.academic_term,
            content_slug=body.content_slug,
            moodle_course_id=body.moodle_course_id,
        )
    except UniqueViolation as exc:
        raise conflict(
            f"Stream with code '{body.code}' already exists.",
            details={"code": body.code},
        ) from exc


async def update_stream(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
    body: StreamUpdateRequest,
) -> StreamResponse:
    updates = body.model_dump(exclude_unset=True)
    try:
        updated = await streams_repo.update_stream(conn, stream_id, updates)
    except UniqueViolation as exc:
        raise conflict(
            f"Stream with code '{updates.get('code', '')}' already exists.",
            details={"code": updates.get("code")},
        ) from exc

    if updated is None:
        raise not_found("Stream not found.", details={"stream_id": str(stream_id)})
    return updated


async def delete_stream(conn: AsyncConnection[dict[str, Any]], stream_id: UUID) -> None:
    try:
        deleted = await streams_repo.delete_stream(conn, stream_id)
    except ForeignKeyViolation as exc:
        raise conflict(
            "Cannot delete stream with existing groups or defense sessions; archive it instead.",
            details={"stream_id": str(stream_id)},
        ) from exc
    if not deleted:
        raise not_found("Stream not found.", details={"stream_id": str(stream_id)})


async def list_stream_assignments_for_user(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    stream_id: UUID,
    *,
    include_inactive: bool,
) -> list[StreamAssignmentResponse]:
    if user.role == "student":
        if user.group_id is None:
            raise forbidden(
                "You are not assigned to any active group.",
                code=ErrorCode.GROUP_NOT_ALLOWED,
            )
        if await groups_repo.get_group_stream_id(conn, user.group_id) != stream_id:
            raise forbidden(
                "You do not have access to assignments of another stream.",
                code=ErrorCode.GROUP_NOT_ALLOWED,
            )
        return await assignments_repo.list_stream_assignments(
            conn,
            stream_id,
            include_inactive=False,
            student_id=user.id,
        )

    await ensure_stream_access(conn, user, stream_id, policy_key="streams_read")
    if not await streams_repo.stream_exists(conn, stream_id):
        raise not_found("Stream not found.", details={"stream_id": str(stream_id)})
    return await assignments_repo.list_stream_assignments(
        conn,
        stream_id,
        include_inactive=include_inactive,
    )


def _is_moodle_assignment_unique_violation(exc: UniqueViolation) -> bool:
    diag = getattr(exc, "diag", None)
    if getattr(diag, "constraint_name", None) == "uq_stream_assignments_stream_moodle":
        return True
    err_text = str(exc)
    return "uq_stream_assignments_stream_moodle" in err_text or "moodle_assignment_id" in err_text


async def create_stream_assignment(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    stream_id: UUID,
    body: StreamAssignmentCreateRequest,
) -> StreamAssignmentResponse:
    await ensure_stream_access(conn, user, stream_id, policy_key="assignments_write")
    if not await streams_repo.stream_exists(conn, stream_id):
        raise not_found("Stream not found.", details={"stream_id": str(stream_id)})

    try:
        return await assignments_repo.create_assignment(conn, stream_id, **body.model_dump())
    except UniqueViolation as exc:
        if _is_moodle_assignment_unique_violation(exc):
            raise conflict(
                "This Moodle assignment is already linked to another assignment in this stream.",
                details={
                    "stream_id": str(stream_id),
                    "moodle_assignment_id": body.moodle_assignment_id,
                },
            ) from exc
        raise conflict(
            f"Assignment '{body.title}' already exists in this stream.",
            details={"stream_id": str(stream_id), "title": body.title},
        ) from exc


async def update_stream_assignment(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    assignment_id: UUID,
    body: StreamAssignmentUpdateRequest,
) -> StreamAssignmentResponse:
    existing = await assignments_repo.get_assignment_by_id(conn, assignment_id)
    if existing is None:
        raise not_found("Assignment not found.", details={"assignment_id": str(assignment_id)})

    await ensure_stream_access(conn, user, existing.stream_id, policy_key="assignments_write")
    updates = body.model_dump(exclude_unset=True)
    try:
        updated = await assignments_repo.update_assignment(conn, assignment_id, updates)
    except UniqueViolation as exc:
        if _is_moodle_assignment_unique_violation(exc):
            raise conflict(
                "This Moodle assignment is already linked to another assignment in this stream.",
                details={"moodle_assignment_id": updates.get("moodle_assignment_id")},
            ) from exc
        raise conflict(
            "An assignment with this title already exists in the stream.",
            details={"title": updates.get("title")},
        ) from exc

    if updated is None:
        raise not_found("Assignment not found.", details={"assignment_id": str(assignment_id)})
    return updated


async def sync_stream_assignments_from_moodle(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    stream_id: UUID,
    body: MoodleAssignmentSyncRequest,
) -> MoodleAssignmentSyncResponse:
    """Batch-create or map stream assignments to Moodle assignment IDs atomically."""
    await ensure_stream_access(conn, user, stream_id, policy_key="assignments_write")
    if not await streams_repo.stream_exists(conn, stream_id):
        raise not_found("Stream not found.", details={"stream_id": str(stream_id)})

    created_count = 0
    updated_count = 0
    try:
        async with conn.transaction():
            existing = await assignments_repo.list_stream_assignments(
                conn,
                stream_id,
                include_inactive=True,
            )
            by_id = {a.id: a for a in existing}
            by_moodle_id = {
                a.moodle_assignment_id: a for a in existing if a.moodle_assignment_id is not None
            }
            by_lower_title = {a.title.strip().lower(): a for a in existing}
            next_sort_order = max((a.sort_order for a in existing), default=0) + 1
            touched_target_ids: set[UUID] = set()

            for item in body.items:
                matched: StreamAssignmentResponse | None = None
                if item.target_assignment_id is not None:
                    matched = by_id.get(item.target_assignment_id)
                    if matched is None:
                        raise not_found(
                            "Target assignment not found in this stream.",
                            details={
                                "stream_id": str(stream_id),
                                "target_assignment_id": str(item.target_assignment_id),
                            },
                        )
                else:
                    matched = by_moodle_id.get(item.moodle_assignment_id) or by_lower_title.get(
                        item.title.strip().lower()
                    )

                if matched is not None:
                    if matched.id in touched_target_ids:
                        raise conflict(
                            "Multiple Moodle items map to the same local assignment.",
                            details={
                                "stream_id": str(stream_id),
                                "assignment_id": str(matched.id),
                            },
                        )
                    holder = by_moodle_id.get(item.moodle_assignment_id)
                    if holder is not None and holder.id != matched.id:
                        raise conflict(
                            "This Moodle assignment is already linked to another "
                            "assignment in this stream.",
                            details={
                                "stream_id": str(stream_id),
                                "moodle_assignment_id": item.moodle_assignment_id,
                            },
                        )
                    if (
                        matched.moodle_assignment_id is not None
                        and matched.moodle_assignment_id != item.moodle_assignment_id
                    ):
                        by_moodle_id.pop(matched.moodle_assignment_id, None)
                    updated_row = await assignments_repo.update_assignment(
                        conn,
                        matched.id,
                        {
                            "moodle_assignment_id": item.moodle_assignment_id,
                            "max_grade": item.max_grade,
                        },
                    )
                    touched_target_ids.add(matched.id)
                    if updated_row is not None:
                        by_id[updated_row.id] = updated_row
                        by_moodle_id[item.moodle_assignment_id] = updated_row
                    else:
                        by_moodle_id[item.moodle_assignment_id] = matched
                    updated_count += 1
                else:
                    if item.moodle_assignment_id in by_moodle_id:
                        raise conflict(
                            "This Moodle assignment is already linked to another "
                            "assignment in this stream.",
                            details={
                                "stream_id": str(stream_id),
                                "moodle_assignment_id": item.moodle_assignment_id,
                            },
                        )
                    created_row = await assignments_repo.create_assignment(
                        conn,
                        stream_id,
                        work_type=item.work_type,
                        title=item.title,
                        moodle_assignment_id=item.moodle_assignment_id,
                        max_grade=item.max_grade,
                        sort_order=next_sort_order,
                        is_active=True,
                    )
                    next_sort_order += 1
                    by_id[created_row.id] = created_row
                    by_moodle_id[item.moodle_assignment_id] = created_row
                    by_lower_title[created_row.title.strip().lower()] = created_row
                    touched_target_ids.add(created_row.id)
                    created_count += 1

            refreshed = await assignments_repo.list_stream_assignments(
                conn,
                stream_id,
                include_inactive=True,
            )
    except UniqueViolation as exc:
        if _is_moodle_assignment_unique_violation(exc):
            raise conflict(
                "One or more Moodle assignments are already linked to another "
                "assignment in this stream.",
                details={"stream_id": str(stream_id)},
            ) from exc
        raise conflict(
            "One or more assignments conflict with existing titles in this stream.",
            details={"stream_id": str(stream_id)},
        ) from exc

    return MoodleAssignmentSyncResponse(
        created_count=created_count,
        updated_count=updated_count,
        assignments=refreshed,
    )


async def delete_stream_assignment(
    conn: AsyncConnection[dict[str, Any]],
    assignment_id: UUID,
) -> None:
    try:
        deleted = await assignments_repo.delete_assignment(conn, assignment_id)
    except ForeignKeyViolation as exc:
        raise conflict(
            "Cannot delete assignment with existing defense bookings; deactivate it instead.",
            details={"assignment_id": str(assignment_id)},
        ) from exc
    if not deleted:
        raise not_found("Assignment not found.", details={"assignment_id": str(assignment_id)})


async def list_groups_for_user(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    *,
    stream_id: UUID | None,
    include_inactive: bool,
) -> list[GroupDetailResponse]:
    if stream_id is not None:
        await ensure_stream_access(conn, user, stream_id, policy_key="groups_read")
    allowed_group_ids = await get_accessible_group_ids(conn, user, "groups_read")
    return await groups_repo.list_groups(
        conn,
        stream_id=stream_id,
        include_inactive=include_inactive,
        allowed_group_ids=allowed_group_ids,
    )


async def _validate_teacher_ids(
    conn: AsyncConnection[dict[str, Any]],
    teacher_ids: list[UUID],
) -> None:
    invalid = await groups_repo.fetch_invalid_teacher_ids(conn, teacher_ids)
    if invalid:
        raise bad_request(
            "All teacher_ids must belong to existing teacher or superadmin profiles.",
            details={"invalid_teacher_ids": [str(tid) for tid in invalid]},
        )


async def create_group(
    conn: AsyncConnection[dict[str, Any]],
    body: GroupCreateRequest,
) -> GroupDetailResponse:
    if not await streams_repo.stream_exists(conn, body.stream_id):
        raise not_found("Stream not found.", details={"stream_id": str(body.stream_id)})
    await _validate_teacher_ids(conn, body.teacher_ids)

    try:
        async with conn.transaction():
            group_id = await groups_repo.create_group(conn, **body.model_dump())
    except UniqueViolation as exc:
        raise conflict(
            f"Group '{body.name}' already exists in this stream.",
            details={"stream_id": str(body.stream_id), "name": body.name},
        ) from exc

    group = await groups_repo.get_group_detail_by_id(conn, group_id)
    assert group is not None
    return group


async def update_group(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
    body: GroupUpdateRequest,
) -> GroupDetailResponse:
    updates = body.model_dump(exclude_unset=True, exclude={"teacher_ids"})
    teacher_ids = body.teacher_ids if "teacher_ids" in body.model_fields_set else None
    if teacher_ids is not None:
        await _validate_teacher_ids(conn, teacher_ids)

    try:
        async with conn.transaction():
            found = await groups_repo.update_group(conn, group_id, updates, teacher_ids)
    except UniqueViolation as exc:
        raise conflict(
            "A group with this name already exists in the stream.",
            details={"name": updates.get("name")},
        ) from exc

    if not found:
        raise not_found("Group not found.", details={"group_id": str(group_id)})
    group = await groups_repo.get_group_detail_by_id(conn, group_id)
    assert group is not None
    return group


async def delete_group(conn: AsyncConnection[dict[str, Any]], group_id: UUID) -> None:
    async with conn.transaction():
        if await groups_repo.get_group_stream_id(conn, group_id, for_update=True) is None:
            raise not_found("Group not found.", details={"group_id": str(group_id)})

        profiles_count, sessions_count = await groups_repo.count_group_blocking_refs(conn, group_id)
        if profiles_count > 0 or sessions_count > 0:
            raise conflict(
                "Cannot delete group with assigned students or defense sessions; "
                "deactivate it instead.",
                details={
                    "group_id": str(group_id),
                    "students_count": profiles_count,
                    "sessions_count": sessions_count,
                },
            )
        await groups_repo.delete_group(conn, group_id)


async def list_group_students_for_user(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    group_id: UUID,
) -> list[GroupStudentResponse]:
    await ensure_group_access(conn, user, group_id, "students_read")
    if await groups_repo.get_group_stream_id(conn, group_id) is None:
        raise not_found("Group not found.", details={"group_id": str(group_id)})
    return await roster_repo.list_group_students(conn, group_id)


async def upsert_group_student(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    group_id: UUID,
    body: GroupStudentUpsertRequest,
    settings: Settings,
) -> GroupStudentResponse:
    await ensure_group_access(conn, user, group_id, "students_manage")
    if await groups_repo.get_group_stream_id(conn, group_id) is None:
        raise not_found("Group not found.", details={"group_id": str(group_id)})

    if not is_email_domain_allowed(body.email, settings.allowed_email_domain):
        if not await roster_repo.is_email_in_whitelist(conn, body.email):
            raise bad_request(
                f"Email must belong to @{settings.allowed_email_domain} or be whitelisted.",
                details={"email": body.email},
            )

    try:
        async with conn.transaction():
            existing_profile = await roster_repo.get_profile_by_email(
                conn,
                body.email,
                for_update=True,
            )
            existing_preassigned = await roster_repo.get_preassigned_student_by_email(
                conn,
                body.email,
                for_update=True,
            )

            await ensure_can_manage_student(
                conn,
                user,
                target_role=existing_profile["role"] if existing_profile is not None else None,
                current_group_id=(
                    existing_profile["group_id"] if existing_profile is not None else None
                ),
                new_group_id=group_id,
                changing_group=True,
                preassigned_group_id=(
                    existing_preassigned["group_id"] if existing_preassigned is not None else None
                ),
                verified_group_ids={group_id},
                student_only=True,
            )

            existing_group_id = (
                existing_profile["group_id"]
                if existing_profile is not None and existing_profile["group_id"] is not None
                else (
                    existing_preassigned["group_id"] if existing_preassigned is not None else None
                )
            )
            if existing_group_id is not None and existing_group_id != group_id:
                if not body.confirm_reassign:
                    current_group = await groups_repo.get_group_brief(conn, existing_group_id)
                    raise conflict(
                        "Student is already assigned to another group; "
                        "confirm reassignment to move them.",
                        details={
                            "reason": "ALREADY_IN_GROUP",
                            "current_group_id": str(existing_group_id),
                            "current_group_name": (
                                str(current_group["name"]) if current_group else ""
                            ),
                            "current_stream_code": (
                                str(current_group["stream_code"]) if current_group else ""
                            ),
                        },
                    )

            profile_id: UUID | None = None
            resulting_name = body.full_name
            status: GroupStudentStatus = "preassigned"
            if existing_profile is not None:
                profile_id = existing_profile["id"]
                updated_name = await roster_repo.assign_profile_to_group(
                    conn,
                    profile_id,
                    group_id,
                    body.full_name,
                )
                if updated_name is None:
                    raise conflict(
                        "Student profile changed concurrently; please retry.",
                        code=ErrorCode.CONFLICT,
                    )
                resulting_name = updated_name
                status = "registered"

            await roster_repo.upsert_preassigned_student(
                conn,
                email=body.email,
                full_name=body.full_name,
                group_id=group_id,
            )
    except ForeignKeyViolation as exc:
        raise not_found("Target group not found.", details={"group_id": str(group_id)}) from exc

    return GroupStudentResponse(
        email=body.email,
        full_name=resulting_name,
        profile_id=profile_id,
        group_id=group_id,
        status=status,
    )


async def detach_group_student(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    group_id: UUID,
    raw_email: str,
) -> None:
    await ensure_group_access(conn, user, group_id, "students_manage")
    email = _normalize_email(raw_email)

    async with conn.transaction():
        existing_profile = await roster_repo.get_profile_by_email(conn, email, for_update=True)
        profile_detached = False
        if existing_profile is not None and existing_profile["group_id"] == group_id:
            await ensure_can_manage_student(
                conn,
                user,
                target_role=existing_profile["role"],
                current_group_id=existing_profile["group_id"],
                new_group_id=None,
                changing_group=True,
                verified_group_ids={group_id},
                student_only=True,
            )
            detached = await roster_repo.detach_profile_from_group(
                conn,
                existing_profile["id"],
                group_id,
            )
            if not detached:
                raise conflict(
                    "Student profile changed concurrently; please retry.",
                    code=ErrorCode.CONFLICT,
                )
            profile_detached = True

        preassigned_deleted = await roster_repo.delete_preassigned_student_in_group(
            conn,
            email,
            group_id,
        )

    if not profile_detached and not preassigned_deleted:
        raise not_found(
            "Student is not assigned to this group.",
            details={"group_id": str(group_id), "email": email},
        )


def _parse_group_mapping(raw_json: str | None) -> dict[str, str]:
    if not raw_json or not raw_json.strip():
        return {}
    try:
        parsed = json.loads(raw_json)
    except json.JSONDecodeError as exc:
        raise bad_request("Поле group_mapping має бути валідним JSON-обʼєктом.") from exc
    if not isinstance(parsed, dict) or not all(
        isinstance(k, str) and isinstance(v, str) for k, v in parsed.items()
    ):
        raise bad_request("Поле group_mapping має містити пари рядок -> рядок.")
    return parsed


async def import_group_csv(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    group_id: UUID,
    raw_bytes: bytes,
    *,
    dry_run: bool,
    settings: Settings,
) -> CsvImportResponse:
    """Import a Moodle CSV roster into a single target group."""
    await ensure_group_access(conn, user, group_id, "students_manage")
    stream_id = await groups_repo.get_group_stream_id(conn, group_id)
    if stream_id is None:
        raise not_found("Group not found.", details={"group_id": str(group_id)})
    rows = parse_moodle_csv(raw_bytes, require_groups_column=False)
    return await import_roster(
        conn,
        user,
        settings,
        rows,
        stream_id=stream_id,
        fixed_group_id=group_id,
        dry_run=dry_run,
    )


async def import_stream_csv(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    stream_id: UUID,
    raw_bytes: bytes,
    *,
    dry_run: bool,
    group_mapping_json: str | None,
    settings: Settings,
) -> CsvImportResponse:
    """Import a full-stream Moodle CSV roster routed by the Groups column."""
    await ensure_stream_access(conn, user, stream_id, policy_key="students_manage")
    if not await streams_repo.stream_exists(conn, stream_id):
        raise not_found("Stream not found.", details={"stream_id": str(stream_id)})
    mapping = _parse_group_mapping(group_mapping_json)
    rows = parse_moodle_csv(raw_bytes, require_groups_column=True)
    return await import_roster(
        conn,
        user,
        settings,
        rows,
        stream_id=stream_id,
        fixed_group_id=None,
        group_mapping=mapping,
        dry_run=dry_run,
    )


async def import_stream_moodle(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    stream_id: UUID,
    body: MoodleRosterImportRequest,
    *,
    settings: Settings,
    x_moodle_token: str | None,
) -> CsvImportResponse:
    """Fetch enrolled students from Moodle course and reuse import_roster (dry_run or commit)."""
    await ensure_stream_access(conn, user, stream_id, policy_key="students_manage")
    stream = await streams_repo.get_stream_moodle_link(conn, stream_id)
    if stream is None:
        raise not_found("Stream not found.", details={"stream_id": str(stream_id)})
    if stream["moodle_course_id"] is None:
        raise bad_request("Потік не привʼязано до курсу Moodle.")

    token, _ = await require_resolved_moodle_token(conn, settings, user.id, x_moodle_token)
    enrolled_users = await MoodleClient(settings.moodle_base_url).get_enrolled_users(
        token,
        int(stream["moodle_course_id"]),
    )
    rows = parse_moodle_enrolled_users(enrolled_users)
    return await import_roster(
        conn,
        user,
        settings,
        rows,
        stream_id=stream_id,
        fixed_group_id=None,
        group_mapping=body.group_mapping,
        dry_run=body.dry_run,
    )


async def bulk_detach_group_students(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    group_id: UUID,
    body: BulkDetachRequest,
) -> BulkDetachResponse:
    """Detach multiple students from a group in one transaction (keeps defense history)."""
    await ensure_group_access(conn, user, group_id, "students_manage")
    if await groups_repo.get_group_stream_id(conn, group_id) is None:
        raise not_found("Group not found.", details={"group_id": str(group_id)})

    profiles = await roster_repo.get_profiles_by_emails(conn, body.emails)
    for email in body.emails:
        profile = profiles.get(email)
        if profile is not None and profile["group_id"] == group_id and profile["role"] != "student":
            await ensure_can_manage_student(
                conn,
                user,
                target_role=profile["role"],
                current_group_id=profile["group_id"],
                new_group_id=None,
                changing_group=True,
                verified_group_ids={group_id},
                student_only=True,
            )

    async with conn.transaction():
        affected = await roster_repo.bulk_detach_group_students(conn, group_id, body.emails)

    not_found_emails = [email for email in body.emails if email not in affected]
    return BulkDetachResponse(detached_count=len(affected), not_found_emails=not_found_emails)
