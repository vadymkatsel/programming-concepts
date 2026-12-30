"""HTTP routes for the defenses slice (/api/v1/defenses)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status

from app.infra.auth import CurrentUser, get_current_user
from app.infra.db import DbConnDep
from app.infra.permissions import Permission, require_permission
from app.modules.defenses.schemas import (
    BookingReorderRequest,
    BookingTransferRequest,
    BookingUpdateRequest,
    DefenseSessionCreateRequest,
    DefenseSessionListResponse,
    DefenseSessionResponse,
    DefenseSessionStatus,
    DefenseSessionUpdateRequest,
    ManualBookingCreateRequest,
    MoodlePullRequest,
    MoodlePullResponse,
    MoodlePushRequest,
    MoodlePushResponse,
    StudentBookingCreateRequest,
    StudentBookingCreateResponse,
    TeacherSessionTableResponse,
    TeacherTableRowResponse,
)
from app.modules.defenses.services import bookings as bookings_service
from app.modules.defenses.services import moodle_sync as moodle_sync_service
from app.modules.defenses.services import sessions as sessions_service

router = APIRouter(prefix="/defenses", tags=["defenses"])
MoodleTokenHeader = Annotated[str | None, Header(alias="X-Moodle-Token")]


@router.get("/sessions", response_model=DefenseSessionListResponse)
async def list_sessions(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    conn: DbConnDep,
    mine: Annotated[bool | None, Query()] = None,
    teacher_id: Annotated[UUID | None, Query()] = None,
    stream_id: Annotated[UUID | None, Query()] = None,
    session_status: Annotated[DefenseSessionStatus | None, Query(alias="status")] = None,
) -> DefenseSessionListResponse:
    """List role-adaptive defense sessions (private lottery for students)."""
    sessions = await sessions_service.list_sessions_for_user(
        conn,
        user,
        mine=mine,
        teacher_id=teacher_id,
        stream_id=stream_id,
        status=session_status,
    )
    return DefenseSessionListResponse(sessions=sessions)


@router.post(
    "/sessions",
    response_model=DefenseSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_session(
    body: DefenseSessionCreateRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
) -> DefenseSessionResponse:
    """Create a new defense session linked to one or more groups."""
    return await sessions_service.create_session(conn, user, body)


@router.patch("/sessions/{session_id}", response_model=DefenseSessionResponse)
async def update_session(
    session_id: UUID,
    body: DefenseSessionUpdateRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
) -> DefenseSessionResponse:
    """Update a defense session (closing stops new bookings without altering ticket statuses)."""
    return await sessions_service.update_session(conn, user, session_id, body)


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_session(
    session_id: UUID,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
) -> Response:
    """Delete an empty defense session (no non-cancelled bookings)."""
    await sessions_service.delete_session(conn, user, session_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/sessions/{session_id}/bookings",
    response_model=StudentBookingCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def book_tickets(
    session_id: UUID,
    body: StudentBookingCreateRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_BOOK))],
    conn: DbConnDep,
) -> StudentBookingCreateResponse:
    """Atomically book 1..N tickets (1 work = 1 ticket) into an open defense session."""
    tickets = await bookings_service.book_tickets_for_student(conn, user, session_id, body)
    return StudentBookingCreateResponse(tickets=tickets)


@router.delete("/bookings/{booking_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_booking(
    booking_id: UUID,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    conn: DbConnDep,
) -> Response:
    """Cancel a booking without shifting other queue positions."""
    await bookings_service.cancel_booking(conn, user, booking_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/sessions/{session_id}/table", response_model=TeacherSessionTableResponse)
async def get_session_table(
    request: Request,
    response: Response,
    session_id: UUID,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
    x_moodle_token: MoodleTokenHeader = None,
) -> TeacherSessionTableResponse:
    """Fetch the teacher defense queue table (best-effort Moodle enrichment when linked)."""
    response.headers["Cache-Control"] = "private, no-store"
    return await bookings_service.get_session_table(
        conn,
        user,
        session_id,
        settings=request.app.state.settings,
        x_moodle_token=x_moodle_token,
    )


@router.post("/sessions/{session_id}/moodle-push", response_model=MoodlePushResponse)
async def push_session_grades_to_moodle(
    request: Request,
    session_id: UUID,
    body: MoodlePushRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
    x_moodle_token: MoodleTokenHeader = None,
) -> MoodlePushResponse:
    """Batch-push selected completed grades to Moodle (`mod_assign_save_grades`)."""
    return await moodle_sync_service.push_session_grades_to_moodle(
        conn,
        request.app.state.settings,
        user,
        session_id,
        body,
        x_moodle_token,
    )


@router.post("/sessions/{session_id}/moodle-pull", response_model=MoodlePullResponse)
async def pull_session_grades_from_moodle(
    request: Request,
    session_id: UUID,
    body: MoodlePullRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
    x_moodle_token: MoodleTokenHeader = None,
) -> MoodlePullResponse:
    """Pull grades from Moodle into defense_bookings and record sync metadata."""
    return await moodle_sync_service.pull_session_grades_from_moodle(
        conn,
        request.app.state.settings,
        user,
        session_id,
        body,
        x_moodle_token,
    )


@router.get("/moodle-file")
async def download_moodle_file(
    request: Request,
    url: Annotated[str, Query(min_length=1, max_length=2000)],
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
    x_moodle_token: MoodleTokenHeader = None,
) -> Response:
    """SSRF-safe authenticated proxy for downloading Moodle submission files."""
    return await moodle_sync_service.download_moodle_file(
        conn,
        request.app.state.settings,
        user,
        url,
        x_moodle_token,
    )


@router.patch("/bookings/{booking_id}", response_model=TeacherTableRowResponse)
async def update_booking(
    booking_id: UUID,
    body: BookingUpdateRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
) -> TeacherTableRowResponse:
    """Update booking status, grade (auto-completes active rows), or teacher note."""
    return await bookings_service.update_booking(conn, user, booking_id, body)


@router.post(
    "/sessions/{session_id}/bookings/manual",
    response_model=TeacherTableRowResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_manual_booking(
    session_id: UUID,
    body: ManualBookingCreateRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
) -> TeacherTableRowResponse:
    """Manually add a student booking (bypasses per-student limit, enforces max_tickets)."""
    return await bookings_service.create_manual_booking(conn, user, session_id, body)


@router.post(
    "/bookings/{booking_id}/transfer",
    response_model=TeacherTableRowResponse,
    status_code=status.HTTP_201_CREATED,
)
async def transfer_booking(
    booking_id: UUID,
    body: BookingTransferRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
) -> TeacherTableRowResponse:
    """Atomically transfer an active booking to a draft or open session in the same stream."""
    return await bookings_service.transfer_booking(conn, user, booking_id, body)


@router.post("/sessions/{session_id}/bookings/reorder", response_model=TeacherSessionTableResponse)
async def reorder_booking(
    session_id: UUID,
    body: BookingReorderRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.DEFENSES_MANAGE))],
    conn: DbConnDep,
) -> TeacherSessionTableResponse:
    """Atomically move an active booking to a free slot or swap with another active booking."""
    return await bookings_service.reorder_booking(conn, user, session_id, body)
