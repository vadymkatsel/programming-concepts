"""FastAPI routes for users (/api/v1/users) and whitelist (/api/v1/allowed-emails)."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response, status
from psycopg import AsyncConnection

from app.infra.auth import CurrentUser, UserRole, get_current_user
from app.infra.db import get_db_conn
from app.infra.permissions import Permission, require_permission
from app.modules.users import service
from app.modules.users.schemas import (
    AllowedEmailCreateRequest,
    AllowedEmailListResponse,
    AllowedEmailResponse,
    UserAdminResponse,
    UserListResponse,
    UserUpdateRequest,
)

users_router = APIRouter(prefix="/users", tags=["users"])
allowed_emails_router = APIRouter(prefix="/allowed-emails", tags=["allowed-emails"])


@users_router.get("", response_model=UserListResponse)
async def list_users(
    user: Annotated[CurrentUser, Depends(require_permission(Permission.USERS_READ))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    role: Annotated[UserRole | None, Query()] = None,
    group_id: Annotated[UUID | None, Query()] = None,
    stream_id: Annotated[UUID | None, Query()] = None,
    q: Annotated[str | None, Query(max_length=200)] = None,
    unassigned_only: Annotated[bool, Query()] = False,
    limit: Annotated[int, Query(ge=1, le=1000)] = 500,
) -> UserListResponse:
    """List users visible to the caller with optional filters."""
    users = await service.list_users_for_caller(
        conn,
        user,
        role=role,
        group_id=group_id,
        stream_id=stream_id,
        q=q,
        unassigned_only=unassigned_only,
        limit=limit,
    )
    return UserListResponse(users=users)


@users_router.patch("/{user_id}", response_model=UserAdminResponse)
async def update_user(
    user_id: UUID,
    body: UserUpdateRequest,
    request: Request,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> UserAdminResponse:
    """Update user role (superadmin only), group assignment, or full name."""
    request.state.current_user = user
    return await service.update_user(conn, user, user_id, body)


@allowed_emails_router.get("", response_model=AllowedEmailListResponse)
async def list_allowed_emails(
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.ALLOWED_EMAILS_MANAGE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> AllowedEmailListResponse:
    """List all whitelisted external emails (superadmin only)."""
    items = await service.list_allowed_emails(conn)
    return AllowedEmailListResponse(items=items)


@allowed_emails_router.post(
    "",
    response_model=AllowedEmailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_allowed_email(
    body: AllowedEmailCreateRequest,
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.ALLOWED_EMAILS_MANAGE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
) -> AllowedEmailResponse:
    """Add an external email to the login whitelist (superadmin only)."""
    return await service.create_allowed_email(conn, body)


@allowed_emails_router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def delete_allowed_email(
    _user: Annotated[CurrentUser, Depends(require_permission(Permission.ALLOWED_EMAILS_MANAGE))],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    email: Annotated[str, Query(min_length=3, max_length=254)],
) -> Response:
    """Remove an external email from the login whitelist (superadmin only)."""
    await service.delete_allowed_email(conn, email)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


router = APIRouter()
router.include_router(users_router)
router.include_router(allowed_emails_router)
