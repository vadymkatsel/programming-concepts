"""HTTP routes for the grading slice (/api/v1/grading)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Path, Request, Response, status

from app.infra.auth import CurrentUser
from app.infra.config import Settings
from app.infra.db import DbConnDep
from app.infra.permissions import Permission, require_permission
from app.modules.grading import service
from app.modules.grading.schemas import (
    MoodleAssignmentListResponse,
    MoodleCourseListResponse,
    MoodleTokenSaveRequest,
    MoodleTokenSaveResponse,
    MoodleTokenStatusResponse,
    MoodleTokenVerifyResponse,
)

router = APIRouter(prefix="/grading", tags=["grading"])

StaffDep = Annotated[CurrentUser, Depends(require_permission(Permission.GRADING_MANAGE))]
MoodleTokenHeader = Annotated[str | None, Header(alias="X-Moodle-Token")]


def _get_settings(request: Request) -> Settings:
    return request.app.state.settings


@router.get("/token/status", response_model=MoodleTokenStatusResponse)
async def get_token_status(
    request: Request,
    response: Response,
    user: StaffDep,
    conn: DbConnDep,
) -> MoodleTokenStatusResponse:
    """Return metadata for the current user's optional encrypted Moodle token."""
    response.headers["Cache-Control"] = "no-store"
    return await service.get_token_status(conn, _get_settings(request), user)


@router.post("/token/verify", response_model=MoodleTokenVerifyResponse)
async def verify_token(
    request: Request,
    response: Response,
    user: StaffDep,
    conn: DbConnDep,
    x_moodle_token: MoodleTokenHeader = None,
) -> MoodleTokenVerifyResponse:
    """Verify the X-Moodle-Token header or saved token against Moodle site info."""
    response.headers["Cache-Control"] = "no-store"
    return await service.verify_token(conn, _get_settings(request), user, x_moodle_token)


@router.post("/token", response_model=MoodleTokenSaveResponse)
async def save_token(
    request: Request,
    response: Response,
    body: MoodleTokenSaveRequest,
    user: StaffDep,
    conn: DbConnDep,
) -> MoodleTokenSaveResponse:
    """Verify, encrypt (Fernet), and store a teacher's Moodle token after opt-in consent."""
    response.headers["Cache-Control"] = "no-store"
    return await service.save_token(conn, _get_settings(request), user, body)


@router.delete("/token", status_code=status.HTTP_204_NO_CONTENT)
async def delete_token(
    user: StaffDep,
    conn: DbConnDep,
) -> Response:
    """Remove the current user's stored encrypted Moodle token."""
    await service.delete_token(conn, user.id)
    return Response(
        status_code=status.HTTP_204_NO_CONTENT,
        headers={"Cache-Control": "no-store"},
    )


@router.get("/moodle/courses", response_model=MoodleCourseListResponse)
async def list_moodle_courses(
    request: Request,
    response: Response,
    user: StaffDep,
    conn: DbConnDep,
    x_moodle_token: MoodleTokenHeader = None,
) -> MoodleCourseListResponse:
    """List Moodle courses accessible to the resolved Moodle token."""
    response.headers["Cache-Control"] = "private, no-store"
    return await service.list_moodle_courses(conn, _get_settings(request), user, x_moodle_token)


@router.get(
    "/moodle/courses/{course_id}/assignments",
    response_model=MoodleAssignmentListResponse,
)
async def list_moodle_course_assignments(
    request: Request,
    response: Response,
    course_id: Annotated[int, Path(ge=1)],
    user: StaffDep,
    conn: DbConnDep,
    x_moodle_token: MoodleTokenHeader = None,
) -> MoodleAssignmentListResponse:
    """List Moodle `mod_assign` activities for the specified course ID."""
    response.headers["Cache-Control"] = "private, no-store"
    return await service.list_moodle_course_assignments(
        conn,
        _get_settings(request),
        user,
        course_id,
        x_moodle_token,
    )
