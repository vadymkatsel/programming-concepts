"""Business logic and atomic transaction boundaries for defense sessions."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from app.infra.auth import CurrentUser
from app.infra.db import DbConn
from app.infra.errors import ErrorCode, bad_request, conflict, forbidden, not_found
from app.infra.permissions import get_accessible_group_ids
from app.modules.defenses.repositories import bookings as bookings_repo
from app.modules.defenses.repositories import sessions as sessions_repo
from app.modules.defenses.schemas import (
    DefenseAssignmentRef,
    DefenseSessionCreateRequest,
    DefenseSessionResponse,
    DefenseSessionUpdateRequest,
    DefenseTeacherRef,
    StudentBookingResponse,
)


def estimated_start(starts_at: datetime, queue_position: int, avg_duration_min: int) -> datetime:
    return starts_at + timedelta(minutes=(queue_position - 1) * avg_duration_min)


def to_student_booking(
    row: dict[str, Any],
    *,
    starts_at: datetime,
    avg_duration_min: int,
) -> StudentBookingResponse:
    position = int(row["queue_position"])
    return StudentBookingResponse(
        id=row["id"],
        session_id=row["session_id"],
        queue_position=position,
        estimated_start_at=estimated_start(starts_at, position, avg_duration_min),
        status=row["status"],
        grade=float(row["grade"]) if row["grade"] is not None else None,
        assignment=DefenseAssignmentRef(
            id=row["assignment_id"],
            work_type=str(row["work_type"]),
            title=str(row["assignment_title"]),
            max_grade=float(row["max_grade"]),
        ),
    )


def to_session_response(
    row: dict[str, Any],
    *,
    my_bookings: list[StudentBookingResponse] | None = None,
) -> DefenseSessionResponse:
    max_tickets = int(row["max_tickets"])
    occupied = int(row["occupied_count"])
    return DefenseSessionResponse(
        id=row["id"],
        stream_id=row["stream_id"],
        stream_code=str(row["stream_code"]),
        stream_name=str(row["stream_name"]),
        moodle_course_id=row.get("moodle_course_id"),
        title=str(row["title"]),
        description=str(row["description"]),
        teacher=DefenseTeacherRef(id=row["teacher_id"], full_name=str(row["teacher_name"])),
        location_or_link=str(row["location_or_link"]),
        starts_at=row["starts_at"],
        ends_at=row["ends_at"],
        avg_duration_min=int(row["avg_duration_min"]),
        max_tickets=max_tickets,
        occupied_tickets_count=occupied,
        available_tickets_count=max(0, max_tickets - occupied),
        max_tickets_per_student=int(row["max_tickets_per_student"]),
        status=row["status"],
        groups=list(row.get("groups", [])),
        my_bookings=my_bookings or [],
    )


def ensure_session_owner(actor: CurrentUser, session_teacher_id: UUID) -> None:
    if actor.role == "superadmin":
        return
    if actor.role != "teacher" or session_teacher_id != actor.id:
        raise forbidden(
            "You can only manage your own defense sessions.",
            code=ErrorCode.FORBIDDEN_ROLE,
        )


async def _validate_groups_for_session(
    conn: DbConn,
    actor: CurrentUser,
    stream_id: UUID,
    group_ids: list[UUID],
) -> None:
    found = await sessions_repo.fetch_groups_in_stream(conn, stream_id, group_ids)
    missing = [str(gid) for gid in group_ids if gid not in found]
    if missing:
        raise bad_request(
            "All groups must exist, be active, and belong to the selected stream.",
            details={"invalid_group_ids": missing},
        )
    if actor.role != "superadmin":
        accessible = await get_accessible_group_ids(conn, actor, "defense_groups")
        if accessible is not None and not set(group_ids).issubset(accessible):
            raise forbidden(
                "You can only link your own assigned groups to a defense session.",
                code=ErrorCode.FORBIDDEN_ROLE,
            )


async def list_sessions_for_user(
    conn: DbConn,
    user: CurrentUser,
    *,
    mine: bool | None,
    teacher_id: UUID | None,
    stream_id: UUID | None,
    status: str | None,
) -> list[DefenseSessionResponse]:
    if user.role == "student":
        rows = await sessions_repo.list_sessions_for_student(
            conn,
            student_id=user.id,
            group_id=user.group_id,
        )
        session_ids = [row["id"] for row in rows]
        bookings_map = await bookings_repo.list_student_bookings_for_sessions(
            conn,
            student_id=user.id,
            session_ids=session_ids,
        )
        return [
            to_session_response(
                row,
                my_bookings=[
                    to_student_booking(
                        b,
                        starts_at=row["starts_at"],
                        avg_duration_min=int(row["avg_duration_min"]),
                    )
                    for b in bookings_map.get(row["id"], [])
                ],
            )
            for row in rows
        ]

    # Staff scope: teacher strictly sees own sessions; superadmin can filter by mine/teacher_id
    if user.role == "teacher":
        effective_teacher_id: UUID | None = user.id
    elif mine is True:
        effective_teacher_id = user.id
    elif mine is False:
        effective_teacher_id = teacher_id
    else:
        effective_teacher_id = teacher_id

    rows = await sessions_repo.list_sessions_for_staff(
        conn,
        teacher_id=effective_teacher_id,
        stream_id=stream_id,
        status=status,
    )
    return [to_session_response(row) for row in rows]


async def create_session(
    conn: DbConn,
    user: CurrentUser,
    body: DefenseSessionCreateRequest,
) -> DefenseSessionResponse:
    if body.status in ("draft", "open") and body.ends_at <= datetime.now(UTC):
        raise bad_request("Cannot create an open or draft defense session in the past.")

    stream = await sessions_repo.get_stream_info(conn, body.stream_id)
    if stream is None:
        raise not_found("Stream not found.", details={"stream_id": str(body.stream_id)})
    if bool(stream["is_archived"]):
        raise conflict("Cannot create a defense session inside an archived stream.")

    target_teacher_id = user.id
    if body.teacher_id is not None and body.teacher_id != user.id:
        if user.role != "superadmin":
            raise forbidden(
                "Teachers can only create sessions assigned to themselves.",
                code=ErrorCode.FORBIDDEN_ROLE,
            )
        if not await sessions_repo.is_valid_staff_teacher(conn, body.teacher_id):
            raise bad_request("Target teacher_id must belong to a teacher or superadmin.")
        target_teacher_id = body.teacher_id

    await _validate_groups_for_session(conn, user, body.stream_id, body.group_ids)

    async with conn.transaction():
        session_id = await sessions_repo.create_session(
            conn,
            teacher_id=target_teacher_id,
            stream_id=body.stream_id,
            group_ids=body.group_ids,
            title=body.title,
            description=body.description,
            location_or_link=body.location_or_link,
            starts_at=body.starts_at,
            ends_at=body.ends_at,
            avg_duration_min=body.avg_duration_min,
            max_tickets=body.max_tickets,
            max_tickets_per_student=body.max_tickets_per_student,
            status=body.status,
        )

    created = await sessions_repo.get_session_by_id(conn, session_id)
    assert created is not None
    return to_session_response(created)


async def update_session(
    conn: DbConn,
    user: CurrentUser,
    session_id: UUID,
    body: DefenseSessionUpdateRequest,
) -> DefenseSessionResponse:
    updates = body.model_dump(exclude_unset=True, exclude={"group_ids"})
    async with conn.transaction():
        locked = await sessions_repo.lock_session_for_update(conn, session_id)
        if locked is None:
            raise not_found("Defense session not found.", details={"session_id": str(session_id)})
        ensure_session_owner(user, locked["teacher_id"])

        if body.group_ids is not None:
            await _validate_groups_for_session(conn, user, locked["stream_id"], body.group_ids)

        next_starts = body.starts_at if body.starts_at is not None else locked["starts_at"]
        next_ends = body.ends_at if body.ends_at is not None else locked["ends_at"]
        if next_ends <= next_starts:
            raise bad_request("ends_at must be strictly after starts_at.")

        next_status = body.status if body.status is not None else locked["status"]
        if next_status == "open" and locked["stream_is_archived"] and locked["status"] != "open":
            raise bad_request("Cannot open a defense session in an archived stream.")
        now = datetime.now(UTC)
        if next_status == "open" and next_ends <= now:
            raise bad_request("Cannot open a defense session that has already ended.")
        is_time_changed = next_starts != locked["starts_at"] or next_ends != locked["ends_at"]
        if (
            next_status == "draft"
            and next_ends <= now
            and (locked["status"] != "draft" or is_time_changed)
        ):
            raise bad_request("Cannot schedule a draft defense session in the past.")

        next_max_tickets = (
            body.max_tickets if body.max_tickets is not None else int(locked["max_tickets"])
        )
        next_per_student = (
            body.max_tickets_per_student
            if body.max_tickets_per_student is not None
            else int(locked["max_tickets_per_student"])
        )
        if next_per_student > next_max_tickets:
            raise bad_request("max_tickets_per_student cannot exceed max_tickets.")

        if body.max_tickets is not None:
            max_pos = await sessions_repo.get_max_occupied_position(conn, session_id)
            if body.max_tickets < max_pos:
                raise conflict(
                    f"Cannot reduce max_tickets below occupied queue position #{max_pos}.",
                    details={"max_occupied_position": max_pos},
                )
        await sessions_repo.update_session(conn, session_id, updates, body.group_ids)

    refreshed = await sessions_repo.get_session_by_id(conn, session_id)
    if refreshed is None:
        raise not_found("Defense session not found.", details={"session_id": str(session_id)})
    return to_session_response(refreshed)


async def delete_session(
    conn: DbConn,
    user: CurrentUser,
    session_id: UUID,
) -> None:
    async with conn.transaction():
        locked = await sessions_repo.lock_session_for_update(conn, session_id)
        if locked is None:
            raise not_found("Defense session not found.", details={"session_id": str(session_id)})
        ensure_session_owner(user, locked["teacher_id"])
        occupied = await sessions_repo.count_non_cancelled_bookings(conn, session_id)
        if occupied > 0:
            raise conflict(
                "Cannot delete a session that has bookings; close it instead.",
                details={"occupied_tickets_count": occupied},
            )
        await sessions_repo.delete_session(conn, session_id)
