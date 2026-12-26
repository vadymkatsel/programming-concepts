"""FastAPI routes for the auth vertical slice (/api/v1/auth)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from psycopg import AsyncConnection

from app.infra.auth import CurrentUser, get_current_user
from app.infra.db import get_db_conn
from app.modules.auth.repository import get_student_group_with_teachers, get_teacher_groups
from app.modules.auth.schemas import AuthMeResponse, GroupSummary

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me", response_model=AuthMeResponse)
async def get_me(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> AuthMeResponse:
    """Return the authenticated user's live profile, role, and group memberships."""
    group: GroupSummary | None = None
    if current_user.group_id is not None:
        group = await get_student_group_with_teachers(conn, current_user.group_id)

    teacher_groups: list[GroupSummary] = []
    if current_user.role in ("teacher", "superadmin"):
        teacher_groups = await get_teacher_groups(conn, current_user.id)

    has_group = (
        group is not None
        if current_user.role == "student"
        else (len(teacher_groups) > 0 or group is not None)
    )
    has_active_group = (
        (group is not None and not group.is_archived)
        if current_user.role == "student"
        else (len(teacher_groups) > 0 or (group is not None and not group.is_archived))
    )

    return AuthMeResponse(
        id=current_user.id,
        email=current_user.email,
        full_name=current_user.full_name,
        avatar_url=current_user.avatar_url,
        role=current_user.role,
        group=group,
        teacher_groups=teacher_groups,
        has_group=has_group,
        has_active_group=has_active_group,
    )
