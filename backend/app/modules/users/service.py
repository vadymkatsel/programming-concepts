"""Business logic for user management, role changes, and allowed_emails whitelist."""

from typing import Any
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.errors import ForeignKeyViolation, UniqueViolation

from app.infra.auth import CurrentUser, UserRole
from app.infra.errors import ErrorCode, bad_request, conflict, forbidden, not_found
from app.infra.permissions import (
    Permission,
    ensure_can_manage_student,
    ensure_group_access,
    ensure_stream_access,
    get_accessible_group_ids,
    has_permission,
)
from app.modules.users import repository
from app.modules.users.schemas import (
    AllowedEmailCreateRequest,
    AllowedEmailResponse,
    UserAdminResponse,
    UserUpdateRequest,
)


def _normalize_email(raw_email: str) -> str:
    email = raw_email.strip().lower()
    parts = email.split("@")
    if len(parts) != 2 or not parts[0] or not parts[1] or "." not in parts[1]:
        raise bad_request("Invalid email address format.")
    return email


async def list_users_for_caller(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    *,
    role: UserRole | None,
    group_id: UUID | None,
    stream_id: UUID | None,
    q: str | None,
    unassigned_only: bool,
    limit: int = 500,
) -> list[UserAdminResponse]:
    allowed_group_ids: set[UUID] | None = None
    effective_role: str | None = role

    if user.role != "superadmin":
        if role is not None and role != "student":
            raise forbidden(
                "Teachers can only list student accounts.",
                code=ErrorCode.FORBIDDEN_ROLE,
            )
        if unassigned_only:
            raise forbidden(
                "Teachers cannot browse unassigned listeners globally.",
                code=ErrorCode.FORBIDDEN_ROLE,
            )
        if stream_id is not None:
            await ensure_stream_access(conn, user, stream_id, policy_key="students_read")
        if group_id is not None:
            await ensure_group_access(conn, user, group_id, "students_read")
        allowed_group_ids = await get_accessible_group_ids(conn, user, "students_read")
        effective_role = "student"

    return await repository.list_users(
        conn,
        role=effective_role,
        group_id=group_id,
        stream_id=stream_id,
        search=q.strip() if q and q.strip() else None,
        unassigned_only=unassigned_only,
        allowed_group_ids=allowed_group_ids,
        limit=limit,
    )


async def update_user(
    conn: AsyncConnection[dict[str, Any]],
    current_user: CurrentUser,
    user_id: UUID,
    body: UserUpdateRequest,
) -> UserAdminResponse:
    updates = body.model_dump(exclude_unset=True)
    wants_role_change = "role" in updates
    wants_student_fields = "group_id" in updates or "full_name" in updates

    if wants_role_change:
        if not has_permission(current_user.role, Permission.USER_ROLES_MANAGE):
            raise forbidden(
                "Only superadmin can change user roles.",
                code=ErrorCode.FORBIDDEN_ROLE,
            )
        if user_id == current_user.id and body.role != "superadmin":
            raise conflict(
                "You cannot remove your own superadmin role.",
                details={"user_id": str(user_id)},
            )

    if wants_student_fields and not has_permission(current_user.role, Permission.STUDENTS_MANAGE):
        raise forbidden(
            "Insufficient permissions to modify user profile.",
            code=ErrorCode.FORBIDDEN_ROLE,
        )

    try:
        async with conn.transaction():
            target = await repository.get_user_by_id(conn, user_id, for_update=True)
            if target is None:
                raise not_found("User not found.", details={"user_id": str(user_id)})

            if wants_student_fields:
                preassigned_group_id: UUID | None = None
                if current_user.role != "superadmin" and "group_id" in updates:
                    preassigned_group_id = await repository.get_preassigned_group_id_by_email(
                        conn,
                        target.email,
                    )
                await ensure_can_manage_student(
                    conn,
                    current_user,
                    target_role=target.role,
                    current_group_id=target.group_id,
                    new_group_id=body.group_id,
                    changing_group="group_id" in updates,
                    preassigned_group_id=preassigned_group_id,
                )

            if "group_id" in updates and body.group_id is not None:
                if not await repository.group_exists(conn, body.group_id):
                    raise not_found(
                        "Target group not found.",
                        details={"group_id": str(body.group_id)},
                    )

            await repository.update_user_profile(conn, user_id, updates)
            if "group_id" in updates:
                await repository.sync_preassigned_group(
                    conn,
                    email=target.email,
                    full_name=updates.get("full_name", target.full_name),
                    group_id=body.group_id,
                )
    except ForeignKeyViolation as exc:
        raise not_found(
            "Target group not found.",
            details={"group_id": str(body.group_id)} if body.group_id is not None else None,
        ) from exc

    updated = await repository.get_user_by_id(conn, user_id)
    assert updated is not None
    return updated


async def list_allowed_emails(
    conn: AsyncConnection[dict[str, Any]],
) -> list[AllowedEmailResponse]:
    return await repository.list_allowed_emails(conn)


async def create_allowed_email(
    conn: AsyncConnection[dict[str, Any]],
    body: AllowedEmailCreateRequest,
) -> AllowedEmailResponse:
    try:
        return await repository.create_allowed_email(conn, email=body.email, note=body.note)
    except UniqueViolation as exc:
        raise conflict(
            f"Email '{body.email}' is already in the whitelist.",
            details={"email": body.email},
        ) from exc


async def delete_allowed_email(
    conn: AsyncConnection[dict[str, Any]],
    raw_email: str,
) -> None:
    email = _normalize_email(raw_email)
    if not await repository.delete_allowed_email(conn, email):
        raise not_found("Email not found in whitelist.", details={"email": email})
