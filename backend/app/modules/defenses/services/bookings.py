"""Business logic and atomic transaction boundaries for defense bookings."""

from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

from psycopg.errors import UniqueViolation

from app.infra.auth import CurrentUser
from app.infra.config import Settings
from app.infra.db import DbConn
from app.infra.errors import ErrorCode, bad_request, conflict, forbidden, not_found
from app.modules.defenses.repositories import bookings as bookings_repo
from app.modules.defenses.repositories import sessions as sessions_repo
from app.modules.defenses.schemas import (
    BookingReorderRequest,
    BookingTransferRequest,
    BookingUpdateRequest,
    DefenseAssignmentRef,
    ManualBookingCreateRequest,
    StudentBookingCreateRequest,
    StudentBookingResponse,
    TeacherSessionTableResponse,
    TeacherTableRowResponse,
)
from app.modules.defenses.services import moodle_sync
from app.modules.defenses.services.sessions import (
    ensure_session_owner,
    estimated_start,
    to_session_response,
    to_student_booking,
)


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _to_table_row(
    row: dict[str, Any],
    *,
    starts_at: datetime,
    avg_duration_min: int,
) -> TeacherTableRowResponse:
    position = int(row["queue_position"])
    return TeacherTableRowResponse(
        id=row["id"],
        session_id=row["session_id"],
        queue_position=position,
        estimated_start_at=estimated_start(starts_at, position, avg_duration_min),
        status=row["status"],
        student_id=row["student_id"],
        student_name=str(row["student_name"]),
        student_email=str(row["student_email"]),
        group_id=row["group_id"],
        group_name=str(row["group_name"]) if row["group_name"] is not None else None,
        assignment=DefenseAssignmentRef(
            id=row["assignment_id"],
            work_type=str(row["work_type"]),
            title=str(row["assignment_title"]),
            max_grade=float(row["max_grade"]),
            moodle_assignment_id=row.get("moodle_assignment_id"),
        ),
        grade=float(row["grade"]) if row["grade"] is not None else None,
        graded_at=row["graded_at"],
        teacher_note=str(row["teacher_note"]),
        moodle_synced_grade=(
            float(row["moodle_synced_grade"])
            if row.get("moodle_synced_grade") is not None
            else None
        ),
        moodle_synced_at=row.get("moodle_synced_at"),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


async def _pick_slot_position(
    conn: DbConn,
    *,
    session_id: UUID,
    max_tickets: int,
    requested_position: int | None,
    context: Literal["manual", "transfer"] = "manual",
) -> int:
    if requested_position is not None:
        if requested_position > max_tickets:
            if context == "transfer":
                raise conflict(
                    f"Queue position #{requested_position} exceeds target max_tickets "
                    f"({max_tickets}). Increase target session capacity first.",
                    code=ErrorCode.NOT_ENOUGH_TICKETS,
                )
            raise conflict(
                f"Queue position #{requested_position} exceeds max_tickets "
                f"({max_tickets}). Increase session capacity first.",
                code=ErrorCode.NOT_ENOUGH_TICKETS,
            )
        occupant = await bookings_repo.get_booking_at_position(
            conn,
            session_id,
            requested_position,
        )
        if occupant is not None:
            if context == "transfer":
                raise conflict(
                    f"Queue position #{requested_position} is occupied in target session.",
                )
            raise conflict(
                f"Queue position #{requested_position} is already occupied.",
                details={"queue_position": requested_position},
            )
        return requested_position

    free_positions = await bookings_repo.find_lowest_free_positions(
        conn,
        session_id,
        max_tickets,
        1,
    )
    if not free_positions:
        message = (
            "Target session is full; increase max_tickets before transferring."
            if context == "transfer"
            else "Session is full; increase max_tickets to add another student."
        )
        raise conflict(message, code=ErrorCode.NOT_ENOUGH_TICKETS)
    return free_positions[0]


async def book_tickets_for_student(
    conn: DbConn,
    user: CurrentUser,
    session_id: UUID,
    body: StudentBookingCreateRequest,
) -> list[StudentBookingResponse]:
    if user.group_id is None:
        raise forbidden(
            "You are not assigned to an active group.",
            code=ErrorCode.GROUP_NOT_ALLOWED,
        )

    now = _utcnow()
    try:
        async with conn.transaction():
            session = await sessions_repo.lock_session_for_update(conn, session_id)
            if session is None:
                raise not_found(
                    "Defense session not found.",
                    details={"session_id": str(session_id)},
                )
            if session["status"] != "open" or now >= session["ends_at"]:
                raise conflict(
                    "This defense session is not open for booking.",
                    code=ErrorCode.SESSION_NOT_OPEN,
                )

            if not await sessions_repo.is_group_linked_to_session(conn, session_id, user.group_id):
                raise forbidden(
                    "Your group is not allowed to book this defense session.",
                    code=ErrorCode.GROUP_NOT_ALLOWED,
                )

            stream = await sessions_repo.get_stream_info(conn, session["stream_id"])
            if stream is None or bool(stream["is_archived"]):
                raise conflict(
                    "Cannot book defenses in an archived stream.",
                    code=ErrorCode.SESSION_NOT_OPEN,
                )

            assignments = await bookings_repo.fetch_stream_assignments(
                conn,
                session["stream_id"],
                body.assignment_ids,
            )
            missing = [str(aid) for aid in body.assignment_ids if aid not in assignments]
            if missing:
                raise bad_request(
                    "One or more assignments do not belong to this session's stream.",
                    details={"invalid_assignment_ids": missing},
                )
            inactive = [str(aid) for aid, a in assignments.items() if not bool(a["is_active"])]
            if inactive:
                raise conflict(
                    "One or more selected assignments are currently inactive.",
                    details={"inactive_assignment_ids": inactive},
                )

            existing_count = await bookings_repo.count_student_session_bookings(
                conn,
                session_id,
                user.id,
            )
            per_student_limit = int(session["max_tickets_per_student"])
            requested_count = len(body.assignment_ids)
            if existing_count + requested_count > per_student_limit:
                raise conflict(
                    f"Session limit exceeded (max {per_student_limit} tickets per student).",
                    code=ErrorCode.STUDENT_SESSION_LIMIT_EXCEEDED,
                    details={
                        "existing_count": existing_count,
                        "requested_count": requested_count,
                        "max_tickets_per_student": per_student_limit,
                    },
                )

            blocking = await bookings_repo.find_student_blocking_assignments(
                conn,
                user.id,
                body.assignment_ids,
            )
            if blocking:
                first_aid, first_status = next(iter(blocking.items()))
                if first_status == "completed":
                    raise conflict(
                        "One of the selected assignments is already completed.",
                        code=ErrorCode.ASSIGNMENT_ALREADY_COMPLETED,
                        details={"assignment_id": str(first_aid)},
                    )
                raise conflict(
                    "You already have an active ticket for one of the selected assignments.",
                    code=ErrorCode.ASSIGNMENT_ALREADY_BOOKED,
                    details={"assignment_id": str(first_aid)},
                )

            free_positions = await bookings_repo.find_lowest_free_positions(
                conn,
                session_id,
                int(session["max_tickets"]),
                requested_count,
            )
            if len(free_positions) < requested_count:
                raise conflict(
                    "Not enough free tickets remaining in this defense session.",
                    code=ErrorCode.NOT_ENOUGH_TICKETS,
                    details={
                        "available_tickets_count": len(free_positions),
                        "requested_count": requested_count,
                    },
                )

            entries = list(zip(body.assignment_ids, free_positions, strict=True))
            inserted = await bookings_repo.insert_bookings(
                conn,
                session_id=session_id,
                student_id=user.id,
                entries=entries,
            )
    except UniqueViolation as exc:
        raise conflict(
            "Selected assignment or queue slot was already taken; please retry.",
            code=ErrorCode.ASSIGNMENT_ALREADY_BOOKED,
        ) from exc

    return [
        to_student_booking(
            {
                **row,
                "work_type": assignments[row["assignment_id"]]["work_type"],
                "assignment_title": assignments[row["assignment_id"]]["title"],
                "max_grade": assignments[row["assignment_id"]]["max_grade"],
            },
            starts_at=session["starts_at"],
            avg_duration_min=int(session["avg_duration_min"]),
        )
        for row in inserted
    ]


async def cancel_booking(
    conn: DbConn,
    user: CurrentUser,
    booking_id: UUID,
) -> None:
    detail = await bookings_repo.get_booking_detail(conn, booking_id)
    if detail is None:
        raise not_found("Booking not found.", details={"booking_id": str(booking_id)})

    if user.role == "student":
        if detail["student_id"] != user.id:
            raise forbidden("You can only cancel your own tickets.", code=ErrorCode.FORBIDDEN_ROLE)
    else:
        ensure_session_owner(user, detail["session_teacher_id"])

    async with conn.transaction():
        locked_session = await sessions_repo.lock_session_for_update(conn, detail["session_id"])
        if locked_session is None:
            raise not_found(
                "Defense session not found.",
                details={"session_id": str(detail["session_id"])},
            )
        locked_booking = await bookings_repo.get_booking_detail(conn, booking_id)
        if locked_booking is None or locked_booking["session_id"] != locked_session["id"]:
            raise not_found("Booking not found.", details={"booking_id": str(booking_id)})

        if user.role == "student":
            if locked_booking["student_id"] != user.id:
                raise forbidden(
                    "You can only cancel your own tickets.",
                    code=ErrorCode.FORBIDDEN_ROLE,
                )
            if locked_booking["status"] == "cancelled":
                return
            if locked_booking["status"] != "active":
                raise conflict(
                    "Only active tickets can be cancelled by a student.",
                    code=ErrorCode.CONFLICT,
                )
            if (
                locked_session["status"] != "open"
                or _utcnow() >= locked_session["starts_at"]
            ):
                raise conflict(
                    "Tickets can only be cancelled while the session is open and before it starts.",
                    code=ErrorCode.SESSION_NOT_OPEN,
                )
            await bookings_repo.cancel_booking(conn, booking_id, require_active=True)
        else:
            ensure_session_owner(user, locked_session["teacher_id"])
            if locked_booking["status"] == "cancelled":
                return
            await bookings_repo.cancel_booking(conn, booking_id)


async def get_session_table(
    conn: DbConn,
    user: CurrentUser,
    session_id: UUID,
    *,
    settings: Settings | None = None,
    x_moodle_token: str | None = None,
) -> TeacherSessionTableResponse:
    session = await sessions_repo.get_session_by_id(conn, session_id)
    if session is None:
        raise not_found("Defense session not found.", details={"session_id": str(session_id)})
    ensure_session_owner(user, session["teacher_id"])

    rows = await bookings_repo.list_session_table_rows(conn, session_id)
    starts_at = session["starts_at"]
    avg_duration_min = int(session["avg_duration_min"])
    table_rows = [
        _to_table_row(row, starts_at=starts_at, avg_duration_min=avg_duration_min)
        for row in rows
    ]
    moodle_enriched = False
    moodle_error: str | None = None
    if settings is not None:
        moodle_enriched, moodle_error, table_rows = await moodle_sync.enrich_session_table(
            conn,
            settings,
            user,
            session,
            table_rows,
            x_moodle_token,
        )
    return TeacherSessionTableResponse(
        session=to_session_response(session),
        moodle_enriched=moodle_enriched,
        moodle_error=moodle_error,
        rows=table_rows,
    )


async def update_booking(
    conn: DbConn,
    user: CurrentUser,
    booking_id: UUID,
    body: BookingUpdateRequest,
) -> TeacherTableRowResponse:
    detail = await bookings_repo.get_booking_detail(conn, booking_id)
    if detail is None:
        raise not_found("Booking not found.", details={"booking_id": str(booking_id)})
    ensure_session_owner(user, detail["session_teacher_id"])

    try:
        async with conn.transaction():
            locked_session = await sessions_repo.lock_session_for_update(conn, detail["session_id"])
            if locked_session is None:
                raise not_found(
                    "Defense session not found.",
                    details={"session_id": str(detail["session_id"])},
                )
            ensure_session_owner(user, locked_session["teacher_id"])

            locked_booking = await bookings_repo.get_booking_detail(conn, booking_id)
            if locked_booking is None or locked_booking["session_id"] != locked_session["id"]:
                raise not_found("Booking not found.", details={"booking_id": str(booking_id)})

            updates: dict[str, Any] = body.model_dump(exclude_unset=True)
            if "grade" in updates and body.grade is not None:
                max_grade = float(locked_booking["max_grade"])
                if body.grade > max_grade:
                    raise bad_request(
                        f"Grade cannot exceed assignment max_grade ({max_grade:g}).",
                        details={"grade": body.grade, "max_grade": max_grade},
                    )
                updates["graded_at"] = _utcnow()
                # Grading an active ticket automatically completes it (P1 Moodle-ready behavior)
                if "status" not in updates and locked_booking["status"] == "active":
                    updates["status"] = "completed"
            elif "grade" in updates and body.grade is None:
                updates["graded_at"] = None
                if (
                    "status" not in updates
                    and locked_booking["status"] == "completed"
                    and locked_booking["grade"] is not None
                ):
                    updates["status"] = "active"

            if updates.get("status") == "cancelled":
                updates["cancelled_at"] = _utcnow()
            elif (
                locked_booking["status"] == "cancelled"
                and updates.get("status") in {"active", "completed", "failed"}
            ):
                max_tickets = locked_session.get("max_tickets")
                if max_tickets is not None and int(locked_booking["queue_position"]) > int(
                    max_tickets
                ):
                    raise conflict(
                        "Cannot restore booking because its queue slot exceeds "
                        "current max_tickets.",
                        code=ErrorCode.CONFLICT,
                    )
                updates["cancelled_at"] = None

            updated = await bookings_repo.update_booking(conn, booking_id, updates)
            if not updated:
                raise not_found("Booking not found.", details={"booking_id": str(booking_id)})
    except UniqueViolation as exc:
        constraint = getattr(getattr(exc, "diag", None), "constraint_name", None)
        if constraint == "uq_occupied_queue_position":
            raise conflict(
                "This queue slot is already occupied by another booking.",
                code=ErrorCode.CONFLICT,
            ) from exc
        raise conflict(
            "Student already has an active or completed booking for this assignment.",
            code=ErrorCode.ASSIGNMENT_ALREADY_BOOKED,
        ) from exc

    refreshed = await bookings_repo.get_booking_detail(conn, booking_id)
    if refreshed is None:
        raise not_found("Booking not found.", details={"booking_id": str(booking_id)})
    return _to_table_row(
        refreshed,
        starts_at=refreshed["session_starts_at"],
        avg_duration_min=int(refreshed["session_avg_duration_min"]),
    )


async def create_manual_booking(
    conn: DbConn,
    user: CurrentUser,
    session_id: UUID,
    body: ManualBookingCreateRequest,
) -> TeacherTableRowResponse:
    student = await bookings_repo.get_student_profile_with_stream(conn, body.student_id)
    if student is None:
        raise not_found("Student not found.", details={"student_id": str(body.student_id)})
    if student["role"] != "student":
        raise bad_request("Only student accounts can be added to a defense queue.")

    try:
        async with conn.transaction():
            session = await sessions_repo.lock_session_for_update(conn, session_id)
            if session is None:
                raise not_found(
                    "Defense session not found.",
                    details={"session_id": str(session_id)},
                )
            ensure_session_owner(user, session["teacher_id"])
            if student["stream_id"] != session["stream_id"] or not student["group_is_active"]:
                raise bad_request(
                    "Student must belong to an active group in this session's stream.",
                    details={
                        "student_id": str(body.student_id),
                        "stream_id": str(session["stream_id"]),
                    },
                )

            assignments = await bookings_repo.fetch_stream_assignments(
                conn,
                session["stream_id"],
                [body.assignment_id],
            )
            if body.assignment_id not in assignments:
                raise bad_request("Assignment does not belong to this session's stream.")

            blocking = await bookings_repo.find_student_blocking_assignments(
                conn,
                body.student_id,
                [body.assignment_id],
            )
            if blocking:
                st = blocking[body.assignment_id]
                raise conflict(
                    "Student already has a completed booking for this assignment."
                    if st == "completed"
                    else "Student already has an active ticket for this assignment.",
                    code=(
                        ErrorCode.ASSIGNMENT_ALREADY_COMPLETED
                        if st == "completed"
                        else ErrorCode.ASSIGNMENT_ALREADY_BOOKED
                    ),
                )

            chosen_pos = await _pick_slot_position(
                conn,
                session_id=session_id,
                max_tickets=int(session["max_tickets"]),
                requested_position=body.queue_position,
                context="manual",
            )

            inserted = await bookings_repo.insert_bookings(
                conn,
                session_id=session_id,
                student_id=body.student_id,
                entries=[(body.assignment_id, chosen_pos)],
                teacher_note=body.teacher_note,
            )
    except UniqueViolation as exc:
        raise conflict(
            "Student assignment or queue slot conflict; please retry.",
            code=ErrorCode.CONFLICT,
        ) from exc

    refreshed = await bookings_repo.get_booking_detail(conn, inserted[0]["id"])
    if refreshed is None:
        raise not_found("Booking not found.", details={"booking_id": str(inserted[0]["id"])})
    return _to_table_row(
        refreshed,
        starts_at=refreshed["session_starts_at"],
        avg_duration_min=int(refreshed["session_avg_duration_min"]),
    )


async def transfer_booking(
    conn: DbConn,
    user: CurrentUser,
    booking_id: UUID,
    body: BookingTransferRequest,
) -> TeacherTableRowResponse:
    detail = await bookings_repo.get_booking_detail(conn, booking_id)
    if detail is None:
        raise not_found("Booking not found.", details={"booking_id": str(booking_id)})
    ensure_session_owner(user, detail["session_teacher_id"])

    if detail["session_id"] == body.target_session_id:
        raise bad_request("Target session must differ from the current session.")

    try:
        async with conn.transaction():
            # Deterministic lock order prevents deadlocks on simultaneous A->B / B->A transfers
            locked_map = await sessions_repo.lock_sessions_for_update(
                conn,
                [detail["session_id"], body.target_session_id],
            )
            source = locked_map.get(detail["session_id"])
            target = locked_map.get(body.target_session_id)
            if source is None:
                raise not_found(
                    "Source defense session not found.",
                    details={"session_id": str(detail["session_id"])},
                )
            if target is None:
                raise not_found(
                    "Target defense session not found.",
                    details={"target_session_id": str(body.target_session_id)},
                )
            ensure_session_owner(user, source["teacher_id"])
            ensure_session_owner(user, target["teacher_id"])

            locked_booking = await bookings_repo.get_booking_detail(conn, booking_id)
            if locked_booking is None or locked_booking["session_id"] != source["id"]:
                raise not_found("Booking not found.", details={"booking_id": str(booking_id)})
            if locked_booking["status"] != "active":
                raise conflict("Only active bookings can be transferred to another session.")

            if target["status"] not in {"draft", "open"}:
                raise conflict(
                    "Bookings can only be transferred into a draft or open session.",
                    code=ErrorCode.SESSION_NOT_OPEN,
                )
            if target["stream_id"] != source["stream_id"]:
                raise bad_request("Target session must belong to the same stream.")

            chosen_pos = await _pick_slot_position(
                conn,
                session_id=target["id"],
                max_tickets=int(target["max_tickets"]),
                requested_position=body.queue_position,
                context="transfer",
            )

            # Cancel source first to release uq_student_assignment_active_or_completed
            cancelled = await bookings_repo.cancel_booking(conn, booking_id, require_active=True)
            if not cancelled:
                raise conflict("Only active bookings can be transferred to another session.")

            inserted = await bookings_repo.insert_bookings(
                conn,
                session_id=target["id"],
                student_id=locked_booking["student_id"],
                entries=[(locked_booking["assignment_id"], chosen_pos)],
                teacher_note=str(locked_booking["teacher_note"]),
            )
    except UniqueViolation as exc:
        raise conflict("Queue slot or assignment conflict during transfer.") from exc

    refreshed = await bookings_repo.get_booking_detail(conn, inserted[0]["id"])
    if refreshed is None:
        raise not_found("Booking not found.", details={"booking_id": str(inserted[0]["id"])})
    return _to_table_row(
        refreshed,
        starts_at=refreshed["session_starts_at"],
        avg_duration_min=int(refreshed["session_avg_duration_min"]),
    )


async def reorder_booking(
    conn: DbConn,
    user: CurrentUser,
    session_id: UUID,
    body: BookingReorderRequest,
) -> TeacherSessionTableResponse:
    async with conn.transaction():
        session = await sessions_repo.lock_session_for_update(conn, session_id)
        if session is None:
            raise not_found("Defense session not found.", details={"session_id": str(session_id)})
        ensure_session_owner(user, session["teacher_id"])

        detail = await bookings_repo.get_booking_detail(conn, body.booking_id)
        if detail is None or detail["session_id"] != session_id:
            raise not_found("Booking not found in this session.")
        if detail["status"] != "active":
            raise conflict("Only active bookings can be reordered.")

        max_tickets = int(session["max_tickets"])
        if body.target_position > max_tickets:
            raise bad_request(
                f"target_position must be between 1 and {max_tickets}.",
                details={"max_tickets": max_tickets},
            )

        current_pos = int(detail["queue_position"])
        if current_pos != body.target_position:
            occupant = await bookings_repo.get_booking_at_position(
                conn,
                session_id,
                body.target_position,
            )
            occupant_id: UUID | None = None
            if occupant is not None:
                if occupant["status"] != "active":
                    raise conflict("Cannot swap with a completed or failed ticket.")
                occupant_id = occupant["id"]

            max_pos = await sessions_repo.get_max_occupied_position(conn, session_id)
            temp_pos = max(max_tickets, max_pos) + 1
            await bookings_repo.move_or_swap_booking_position(
                conn,
                booking_id=body.booking_id,
                current_pos=current_pos,
                target_pos=body.target_position,
                occupant_id=occupant_id,
                temp_pos=temp_pos,
            )

    return await get_session_table(conn, user, session_id)
