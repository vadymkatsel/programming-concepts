"""Centralized RBAC capabilities, scopes, and object-level access guards.

To grant/revoke a capability or narrow/widen teacher scope (e.g. STREAM -> GROUP),
edit ROLE_PERMISSIONS or TEACHER_SCOPE_POLICY below in a single line.
"""

from collections.abc import Callable
from enum import StrEnum
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends, Request
from psycopg import AsyncConnection

from app.infra.auth import CurrentUser, UserRole, get_current_user
from app.infra.errors import ErrorCode, conflict, forbidden


class Permission(StrEnum):
    """Fine-grained platform permissions mapped to roles in ROLE_PERMISSIONS."""

    STREAMS_READ = "streams:read"
    STREAMS_WRITE = "streams:write"
    STREAMS_DELETE = "streams:delete"
    ASSIGNMENTS_READ = "assignments:read"
    ASSIGNMENTS_WRITE = "assignments:write"
    ASSIGNMENTS_DELETE = "assignments:delete"
    GROUPS_READ = "groups:read"
    GROUPS_WRITE = "groups:write"
    GROUPS_DELETE = "groups:delete"
    CSV_CREATE_GROUPS = "groups:csv_create"
    USERS_READ = "users:read"
    STUDENTS_MANAGE = "students:manage"
    DEFENSES_MANAGE = "defenses:manage"
    DEFENSES_BOOK = "defenses:book"
    COURSES_MANAGE = "courses:manage"
    GRADING_MANAGE = "grading:manage"
    USER_ROLES_MANAGE = "user_roles:manage"
    ALLOWED_EMAILS_MANAGE = "allowed_emails:manage"


class AccessScope(StrEnum):
    """Configurable scope boundary for teacher operations."""

    ALL = "all"
    STREAM = "stream"
    GROUP = "group"


ROLE_PERMISSIONS: dict[UserRole, frozenset[Permission]] = {
    "superadmin": frozenset(Permission),
    "teacher": frozenset(
        {
            Permission.STREAMS_READ,
            Permission.ASSIGNMENTS_READ,
            Permission.ASSIGNMENTS_WRITE,
            Permission.GROUPS_READ,
            Permission.CSV_CREATE_GROUPS,
            Permission.USERS_READ,
            Permission.STUDENTS_MANAGE,
            Permission.DEFENSES_MANAGE,
            Permission.COURSES_MANAGE,
            Permission.GRADING_MANAGE,
        }
    ),
    "student": frozenset({Permission.DEFENSES_BOOK}),
}

# Switch any entry between AccessScope.STREAM and AccessScope.GROUP (or ALL) in one line.
TEACHER_SCOPE_POLICY: dict[str, AccessScope] = {
    "streams_read": AccessScope.STREAM,
    "assignments_write": AccessScope.STREAM,
    "groups_read": AccessScope.STREAM,
    "students_read": AccessScope.STREAM,
    "students_manage": AccessScope.STREAM,
    "defense_groups": AccessScope.GROUP,
}


def has_permission(role: UserRole, permission: Permission) -> bool:
    """Return True if the role currently holds the requested permission."""
    return permission in ROLE_PERMISSIONS.get(role, frozenset())


def require_permission(permission: Permission) -> Callable[..., CurrentUser]:
    """Dependency factory enforcing a Permission (403 logs via app_error_handler)."""

    async def _permission_guard(
        request: Request,
        user: Annotated[CurrentUser, Depends(get_current_user)],
    ) -> CurrentUser:
        request.state.current_user = user
        if not has_permission(user.role, permission):
            raise forbidden(
                "Insufficient permissions for this action.",
                code=ErrorCode.FORBIDDEN_ROLE,
            )
        return user

    return _permission_guard


async def get_teacher_stream_ids(
    conn: AsyncConnection[dict[str, Any]],
    teacher_id: UUID,
) -> set[UUID]:
    """Return distinct stream IDs where a teacher has at least one group."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT DISTINCT g.stream_id "
            "FROM public.teacher_groups AS tg "
            "JOIN public.groups AS g ON g.id = tg.group_id "
            "WHERE tg.teacher_id = %s",
            (teacher_id,),
        )
        rows = await cur.fetchall()
    return {row["stream_id"] for row in rows}


async def get_accessible_group_ids(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    policy_key: str,
) -> set[UUID] | None:
    """Return allowed group IDs for a user under policy_key, or None if unrestricted."""
    if user.role == "superadmin":
        return None

    scope = TEACHER_SCOPE_POLICY[policy_key]
    if scope == AccessScope.ALL:
        return None
    if scope == AccessScope.GROUP:
        async with conn.cursor() as cur:
            await cur.execute(
                "SELECT group_id FROM public.teacher_groups WHERE teacher_id = %s",
                (user.id,),
            )
            rows = await cur.fetchall()
        return {row["group_id"] for row in rows}

    stream_ids = await get_teacher_stream_ids(conn, user.id)
    if not stream_ids:
        return set()

    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id FROM public.groups WHERE stream_id = ANY(%s)",
            (list(stream_ids),),
        )
        rows = await cur.fetchall()
    return {row["id"] for row in rows}


async def ensure_stream_access(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    stream_id: UUID,
    *,
    policy_key: str = "streams_read",
) -> None:
    """Raise 403 if user cannot access the given stream."""
    if user.role == "superadmin":
        return
    if TEACHER_SCOPE_POLICY.get(policy_key, AccessScope.STREAM) == AccessScope.ALL:
        return
    if stream_id not in await get_teacher_stream_ids(conn, user.id):
        raise forbidden("You do not have access to this stream.", code=ErrorCode.FORBIDDEN_ROLE)


async def ensure_group_access(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    group_id: UUID,
    policy_key: str,
) -> None:
    """Raise 403 if user cannot access the given group."""
    if user.role == "superadmin":
        return
    accessible = await get_accessible_group_ids(conn, user, policy_key)
    if accessible is not None and group_id not in accessible:
        raise forbidden("You do not have access to this group.", code=ErrorCode.FORBIDDEN_ROLE)


async def ensure_can_manage_student(
    conn: AsyncConnection[dict[str, Any]],
    actor: CurrentUser,
    *,
    target_role: str | None,
    current_group_id: UUID | None = None,
    new_group_id: UUID | None = None,
    changing_group: bool = False,
    preassigned_group_id: UUID | None = None,
    verified_group_ids: set[UUID] | None = None,
    student_only: bool = False,
) -> None:
    """Enforce student-only and stream/group scope rules in at most one scope query."""
    if target_role is not None and target_role != "student":
        if actor.role != "superadmin":
            raise forbidden(
                "Only student accounts can be managed via this operation.",
                code=ErrorCode.FORBIDDEN_ROLE,
            )
        if student_only:
            raise conflict(
                "Only student accounts can be assigned to a group roster.",
                code=ErrorCode.CONFLICT,
            )

    if actor.role == "superadmin":
        return

    if current_group_id is None and (not changing_group or new_group_id is None):
        raise forbidden(
            "Teachers cannot edit unassigned listeners outside their groups.",
            code=ErrorCode.FORBIDDEN_ROLE,
        )

    already_ok = verified_group_ids or set()
    to_check = {
        gid
        for gid in (
            preassigned_group_id,
            current_group_id,
            new_group_id if changing_group else None,
        )
        if gid is not None and gid not in already_ok
    }
    if not to_check:
        return

    accessible = await get_accessible_group_ids(conn, actor, "students_manage")
    if accessible is not None and not to_check.issubset(accessible):
        raise forbidden("You do not have access to this group.", code=ErrorCode.FORBIDDEN_ROLE)


async def ensure_can_manage_course(
    conn: AsyncConnection[dict[str, Any]],
    user: CurrentUser,
    content_slug: str,
) -> None:
    """Raise 403 if teacher has no active group in a non-archived stream for content_slug."""
    if user.role == "superadmin":
        return

    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT 1 "
            "FROM public.teacher_groups AS tg "
            "JOIN public.groups AS g ON g.id = tg.group_id "
            "JOIN public.streams AS s ON s.id = g.stream_id "
            "WHERE tg.teacher_id = %s "
            "  AND g.is_active = TRUE "
            "  AND s.is_archived = FALSE "
            "  AND LOWER(TRIM(COALESCE(s.content_slug, ''))) = %s "
            "LIMIT 1",
            (user.id, content_slug.strip().lower()),
        )
        row = await cur.fetchone()

    if row is None:
        raise forbidden(
            "You can only manage modules for courses linked to your active groups.",
            code=ErrorCode.FORBIDDEN_ROLE,
        )
