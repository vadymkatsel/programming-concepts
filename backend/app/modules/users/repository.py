"""Parameterized PostgreSQL queries for users and allowed_emails."""

from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, sql

from app.modules.users.schemas import AllowedEmailResponse, UserAdminResponse


async def _load_teacher_group_ids_map(
    conn: AsyncConnection[dict[str, Any]],
    user_ids: list[UUID],
) -> dict[UUID, list[UUID]]:
    if not user_ids:
        return {}
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT teacher_id, group_id "
            "FROM public.teacher_groups "
            "WHERE teacher_id = ANY(%s) "
            "ORDER BY group_id ASC",
            (user_ids,),
        )
        rows = await cur.fetchall()
    result: dict[UUID, list[UUID]] = {}
    for row in rows:
        result.setdefault(row["teacher_id"], []).append(row["group_id"])
    return result


def _row_to_user(row: dict[str, Any], teacher_group_ids: list[UUID]) -> UserAdminResponse:
    return UserAdminResponse(
        id=row["id"],
        email=row["email"],
        full_name=row["full_name"],
        avatar_url=row["avatar_url"],
        role=row["role"],
        group_id=row["group_id"],
        group_name=row["group_name"],
        stream_id=row["stream_id"],
        stream_name=row["stream_name"],
        teacher_group_ids=teacher_group_ids,
        created_at=row["created_at"],
    )


def _escape_ilike(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def list_users(
    conn: AsyncConnection[dict[str, Any]],
    *,
    role: str | None = None,
    group_id: UUID | None = None,
    stream_id: UUID | None = None,
    search: str | None = None,
    unassigned_only: bool = False,
    allowed_group_ids: set[UUID] | None = None,
    limit: int = 500,
) -> list[UserAdminResponse]:
    """List user profiles with optional filters and scope restriction."""
    if allowed_group_ids is not None and not allowed_group_ids:
        return []

    conditions: list[sql.Composable] = []
    params: list[Any] = []
    if role is not None:
        conditions.append(sql.SQL("p.role = %s"))
        params.append(role)
    if group_id is not None:
        conditions.append(sql.SQL("p.group_id = %s"))
        params.append(group_id)
    if stream_id is not None:
        conditions.append(sql.SQL("g.stream_id = %s"))
        params.append(stream_id)
    if unassigned_only:
        conditions.append(sql.SQL("p.role = 'student' AND p.group_id IS NULL"))
    if allowed_group_ids is not None:
        conditions.append(sql.SQL("p.group_id = ANY(%s)"))
        params.append(list(allowed_group_ids))
    if search:
        pattern = f"%{_escape_ilike(search)}%"
        conditions.append(
            sql.SQL("(p.email ILIKE %s ESCAPE '\\' OR p.full_name ILIKE %s ESCAPE '\\')")
        )
        params.extend([pattern, pattern])

    where_sql = (
        sql.SQL("WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = sql.SQL(
        "SELECT p.id, p.email, p.full_name, p.avatar_url, p.role, p.group_id, "
        "g.name AS group_name, g.stream_id, s.name AS stream_name, p.created_at "
        "FROM public.profiles AS p "
        "LEFT JOIN public.groups AS g ON g.id = p.group_id "
        "LEFT JOIN public.streams AS s ON s.id = g.stream_id "
        "{where} "
        "ORDER BY p.role DESC, p.full_name ASC, p.email ASC "
        "LIMIT %s"
    ).format(where=where_sql)
    params.append(limit)
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        rows = await cur.fetchall()

    teacher_ids = [row["id"] for row in rows if row["role"] in ("teacher", "superadmin")]
    tg_map = await _load_teacher_group_ids_map(conn, teacher_ids)
    return [_row_to_user(row, tg_map.get(row["id"], [])) for row in rows]


async def get_user_by_id(
    conn: AsyncConnection[dict[str, Any]],
    user_id: UUID,
    *,
    for_update: bool = False,
) -> UserAdminResponse | None:
    """Fetch full admin profile view for a single user by ID."""
    query = (
        "SELECT p.id, p.email, p.full_name, p.avatar_url, p.role, p.group_id, "
        "g.name AS group_name, g.stream_id, s.name AS stream_name, p.created_at "
        "FROM public.profiles AS p "
        "LEFT JOIN public.groups AS g ON g.id = p.group_id "
        "LEFT JOIN public.streams AS s ON s.id = g.stream_id "
        "WHERE p.id = %s"
        + (" FOR UPDATE OF p" if for_update else "")
    )
    async with conn.cursor() as cur:
        await cur.execute(query, (user_id,))
        row = await cur.fetchone()
    if row is None:
        return None
    tg_map: dict[UUID, list[UUID]] = {}
    if row["role"] in ("teacher", "superadmin"):
        tg_map = await _load_teacher_group_ids_map(conn, [row["id"]])
    return _row_to_user(row, tg_map.get(row["id"], []))


async def group_exists(conn: AsyncConnection[dict[str, Any]], group_id: UUID) -> bool:
    """Return True if a group with the given ID exists."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT EXISTS (SELECT 1 FROM public.groups WHERE id = %s) AS exists",
            (group_id,),
        )
        row = await cur.fetchone()
    return bool(row and row["exists"])


async def update_user_profile(
    conn: AsyncConnection[dict[str, Any]],
    user_id: UUID,
    updates: dict[str, Any],
) -> None:
    """Update whitelisted columns on public.profiles."""
    allowed = {"role", "group_id", "full_name"}
    filtered = {k: v for k, v in updates.items() if k in allowed}
    if not filtered:
        return
    set_clauses = sql.SQL(", ").join(
        sql.SQL("{} = %s").format(sql.Identifier(col)) for col in filtered
    )
    params = [*filtered.values(), user_id]
    query = sql.SQL("UPDATE public.profiles SET {sets} WHERE id = %s").format(
        sets=set_clauses
    )
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))


async def get_preassigned_group_id_by_email(
    conn: AsyncConnection[dict[str, Any]],
    email: str,
) -> UUID | None:
    """Return group_id from preassigned_students for normalized email, if present."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT group_id FROM public.preassigned_students WHERE lower(trim(email)) = %s",
            (email.strip().lower(),),
        )
        row = await cur.fetchone()
    return row["group_id"] if row is not None else None


async def sync_preassigned_group(
    conn: AsyncConnection[dict[str, Any]],
    *,
    email: str,
    full_name: str,
    group_id: UUID | None,
) -> None:
    """Keep preassigned_students aligned when a user's group is updated or cleared."""
    norm_email = email.strip().lower()
    if group_id is None:
        async with conn.cursor() as cur:
            await cur.execute(
                "DELETE FROM public.preassigned_students WHERE lower(trim(email)) = %s",
                (norm_email,),
            )
        return

    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.preassigned_students (email, full_name, group_id) "
            "VALUES (%s, %s, %s) "
            "ON CONFLICT (email) DO UPDATE SET "
            "group_id = EXCLUDED.group_id, "
            "full_name = CASE WHEN EXCLUDED.full_name <> '' "
            "  THEN EXCLUDED.full_name "
            "  ELSE public.preassigned_students.full_name END, "
            "imported_at = now()",
            (norm_email, full_name, group_id),
        )


async def list_allowed_emails(
    conn: AsyncConnection[dict[str, Any]],
) -> list[AllowedEmailResponse]:
    """List all whitelisted external email entries."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT email, note, created_at "
            "FROM public.allowed_emails "
            "ORDER BY created_at DESC, email ASC"
        )
        rows = await cur.fetchall()
    return [
        AllowedEmailResponse(
            email=row["email"],
            note=row["note"],
            created_at=row["created_at"],
        )
        for row in rows
    ]


async def create_allowed_email(
    conn: AsyncConnection[dict[str, Any]],
    *,
    email: str,
    note: str,
) -> AllowedEmailResponse:
    """Insert a new email whitelist entry."""
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.allowed_emails (email, note) "
            "VALUES (%s, %s) "
            "RETURNING email, note, created_at",
            (email, note),
        )
        row = await cur.fetchone()
    assert row is not None
    return AllowedEmailResponse(
        email=row["email"],
        note=row["note"],
        created_at=row["created_at"],
    )


async def delete_allowed_email(
    conn: AsyncConnection[dict[str, Any]],
    email: str,
) -> bool:
    """Delete an email whitelist entry matching normalized email."""
    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.allowed_emails WHERE lower(trim(email)) = %s RETURNING email",
            (email,),
        )
        row = await cur.fetchone()
    return row is not None
