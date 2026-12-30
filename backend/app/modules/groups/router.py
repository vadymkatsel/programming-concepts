"""FastAPI routes for streams, stream assignments, groups, and group student rosters."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from psycopg import AsyncConnection

from app.infra.auth import CurrentUser, get_current_user
from app.infra.config import Settings, get_settings
from app.infra.db import get_db_conn
from app.infra.permissions import Permission, require_permission
from app.modules.groups import service
from app.modules.groups.roster_import.types import MAX_CSV_BYTES
from app.modules.groups.schemas import (
    BulkDetachRequest,
    BulkDetachResponse,
    CsvImportResponse,
    GroupCreateRequest,
    GroupDetailResponse,
    GroupListResponse,
    GroupStudentListResponse,
    GroupStudentResponse,
    GroupStudentUpsertRequest,
    GroupUpdateRequest,
    MoodleAssignmentSyncRequest,
    MoodleAssignmentSyncResponse,
    MoodleRosterImportRequest,
    StreamAssignmentCreateRequest,
    StreamAssignmentListResponse,
    StreamAssignmentResponse,
    StreamAssignmentUpdateRequest,
    StreamCreateRequest,
    StreamListResponse,
    StreamResponse,
    StreamUpdateRequest,
)

streams_router = APIRouter(prefix="/streams", tags=["streams"])
groups_router = APIRouter(prefix="/groups", tags=["groups"])


@streams_router.get("", response_model=StreamListResponse)
async def list_streams(
    user: Annotated[CurrentUser, Depends(require_permission(Permission.STREAMS_READ))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    include_archived: Annotated[bool, Query()] = False,
) -> StreamListResponse:
    """List streams visible to the current user."""
    streams = await service.list_streams_for_user(conn, user, include_archived=include_archived)
    return StreamListResponse(streams=streams)


@streams_router.post("", response_model=StreamResponse, status_code=status.HTTP_201_CREATED)
async def create_stream(
    body: StreamCreateRequest,
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.STREAMS_WRITE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> StreamResponse:
    """Create a new academic stream (superadmin only)."""
    return await service.create_stream(conn, body)


@streams_router.patch("/{stream_id}", response_model=StreamResponse)
async def update_stream(
    stream_id: UUID,
    body: StreamUpdateRequest,
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.STREAMS_WRITE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> StreamResponse:
    """Update or archive a stream (superadmin only)."""
    return await service.update_stream(conn, stream_id, body)


@streams_router.delete("/{stream_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_stream(
    stream_id: UUID,
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.STREAMS_DELETE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> Response:
    """Physically delete an unreferenced stream (superadmin only)."""
    await service.delete_stream(conn, stream_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@streams_router.post("/{stream_id}/import-csv", response_model=CsvImportResponse)
async def import_stream_csv(
    stream_id: UUID,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.STUDENTS_MANAGE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    settings: Annotated[Settings, Depends(get_settings)],
    file: Annotated[UploadFile, File()],
    dry_run: Annotated[bool, Form()] = True,
    group_mapping: Annotated[str | None, Form()] = None,
) -> CsvImportResponse:
    """Preview (dry_run=true) or atomically import a full-stream Moodle CSV file."""
    raw_bytes = await file.read(MAX_CSV_BYTES + 1)
    return await service.import_stream_csv(
        conn,
        user,
        stream_id,
        raw_bytes,
        dry_run=dry_run,
        group_mapping_json=group_mapping,
        settings=settings,
    )


@streams_router.post("/{stream_id}/import-moodle", response_model=CsvImportResponse)
async def import_stream_moodle(
    stream_id: UUID,
    body: MoodleRosterImportRequest,
    response: Response,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.STUDENTS_MANAGE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    settings: Annotated[Settings, Depends(get_settings)],
    x_moodle_token: Annotated[str | None, Header(alias="X-Moodle-Token")] = None,
) -> CsvImportResponse:
    """Preview (dry_run=true) or atomically import enrolled students from Moodle course."""
    response.headers["Cache-Control"] = "private, no-store"
    return await service.import_stream_moodle(
        conn,
        user,
        stream_id,
        body,
        settings=settings,
        x_moodle_token=x_moodle_token,
    )


@streams_router.get("/{stream_id}/assignments", response_model=StreamAssignmentListResponse)
async def list_stream_assignments(
    stream_id: UUID,
    request: Request,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    include_inactive: Annotated[bool, Query()] = False,
) -> StreamAssignmentListResponse:
    """List assignments for a stream (students see own stream enriched with status/grade)."""
    request.state.current_user = user
    assignments = await service.list_stream_assignments_for_user(
        conn,
        user,
        stream_id,
        include_inactive=include_inactive,
    )
    return StreamAssignmentListResponse(assignments=assignments)


@streams_router.post(
    "/{stream_id}/assignments",
    response_model=StreamAssignmentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_stream_assignment(
    stream_id: UUID,
    body: StreamAssignmentCreateRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.ASSIGNMENTS_WRITE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> StreamAssignmentResponse:
    """Create a new assignment within a stream."""
    return await service.create_stream_assignment(conn, user, stream_id, body)


@streams_router.post(
    "/{stream_id}/assignments/sync-moodle",
    response_model=MoodleAssignmentSyncResponse,
)
async def sync_stream_assignments_from_moodle(
    stream_id: UUID,
    body: MoodleAssignmentSyncRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.ASSIGNMENTS_WRITE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> MoodleAssignmentSyncResponse:
    """Batch-create or map selected Moodle assignments inside a stream."""
    return await service.sync_stream_assignments_from_moodle(conn, user, stream_id, body)


@streams_router.patch("/assignments/{assignment_id}", response_model=StreamAssignmentResponse)
async def update_stream_assignment(
    assignment_id: UUID,
    body: StreamAssignmentUpdateRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.ASSIGNMENTS_WRITE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> StreamAssignmentResponse:
    """Update an assignment within an authorized stream."""
    return await service.update_stream_assignment(conn, user, assignment_id, body)


@streams_router.delete("/assignments/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_stream_assignment(
    assignment_id: UUID,
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.ASSIGNMENTS_DELETE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> Response:
    """Physically delete an unreferenced assignment (superadmin only)."""
    await service.delete_stream_assignment(conn, assignment_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@groups_router.get("", response_model=GroupListResponse)
async def list_groups(
    user: Annotated[CurrentUser, Depends(require_permission(Permission.GROUPS_READ))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    stream_id: Annotated[UUID | None, Query()] = None,
    include_inactive: Annotated[bool, Query()] = False,
) -> GroupListResponse:
    """List groups within the caller's authorized scope."""
    groups = await service.list_groups_for_user(
        conn,
        user,
        stream_id=stream_id,
        include_inactive=include_inactive,
    )
    return GroupListResponse(groups=groups)


@groups_router.post("", response_model=GroupDetailResponse, status_code=status.HTTP_201_CREATED)
async def create_group(
    body: GroupCreateRequest,
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.GROUPS_WRITE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> GroupDetailResponse:
    """Create a group and attach teachers (superadmin only)."""
    return await service.create_group(conn, body)


@groups_router.patch("/{group_id}", response_model=GroupDetailResponse)
async def update_group(
    group_id: UUID,
    body: GroupUpdateRequest,
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.GROUPS_WRITE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> GroupDetailResponse:
    """Update a group or replace its teacher assignments (superadmin only)."""
    return await service.update_group(conn, group_id, body)


@groups_router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_group(
    group_id: UUID,
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.GROUPS_DELETE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> Response:
    """Physically delete a group with no students or defense sessions (superadmin only)."""
    await service.delete_group(conn, group_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@groups_router.get("/{group_id}/students", response_model=GroupStudentListResponse)
async def list_group_students(
    group_id: UUID,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.USERS_READ))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> GroupStudentListResponse:
    """List registered and pending preassigned students in a group."""
    students = await service.list_group_students_for_user(conn, user, group_id)
    return GroupStudentListResponse(students=students)


@groups_router.post("/{group_id}/students", response_model=GroupStudentResponse)
async def upsert_group_student(
    group_id: UUID,
    body: GroupStudentUpsertRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.STUDENTS_MANAGE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> GroupStudentResponse:
    """Manually add or move a student email into a group (updates profile & preassigned)."""
    return await service.upsert_group_student(conn, user, group_id, body, settings)


@groups_router.delete("/{group_id}/students", status_code=status.HTTP_204_NO_CONTENT)
async def detach_group_student(
    group_id: UUID,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.STUDENTS_MANAGE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    email: Annotated[str, Query(min_length=3, max_length=254)],
) -> Response:
    """Detach a student from a group (moves to Listener, keeping defense history)."""
    await service.detach_group_student(conn, user, group_id, email)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@groups_router.post("/{group_id}/import-csv", response_model=CsvImportResponse)
async def import_group_csv(
    group_id: UUID,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.STUDENTS_MANAGE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    settings: Annotated[Settings, Depends(get_settings)],
    file: Annotated[UploadFile, File()],
    dry_run: Annotated[bool, Form()] = True,
) -> CsvImportResponse:
    """Preview (dry_run=true) or atomically import a Moodle CSV file into one group."""
    raw_bytes = await file.read(MAX_CSV_BYTES + 1)
    return await service.import_group_csv(
        conn,
        user,
        group_id,
        raw_bytes,
        dry_run=dry_run,
        settings=settings,
    )


@groups_router.post("/{group_id}/students/bulk-detach", response_model=BulkDetachResponse)
async def bulk_detach_group_students(
    group_id: UUID,
    body: BulkDetachRequest,
    user: Annotated[CurrentUser, Depends(require_permission(Permission.STUDENTS_MANAGE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> BulkDetachResponse:
    """Detach multiple students from a group in one transaction (moves to Listener)."""
    return await service.bulk_detach_group_students(conn, user, group_id, body)


router = APIRouter()
router.include_router(streams_router)
router.include_router(groups_router)
