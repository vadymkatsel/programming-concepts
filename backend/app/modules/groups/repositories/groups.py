"""Parameterized PostgreSQL queries for groups and teacher_groups."""

from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, sql

from app.modules.groups.schemas import GroupDetailResponse, TeacherRef


async def get_group_stream_id(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
    *,
    for_update: bool = False,
) -> UUID | None:
    """Return stream_id for the given group_id, or None if group does not exist."""
    query = (
        "SELECT stream_id FROM public.groups WHERE id = %s FOR UPDATE"
        if for_update
        else "SELECT stream_id FROM public.groups WHERE id = %s"
    )
    async with conn.cursor() as cur:
        await cur.execute(query, (group_id,))
        row = await cur.fetchone()
    return row["stream_id"] if row is not None else None


async def get_group_brief(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
) -> dict[str, Any] | None:
    """Return id, name, and stream_code for a group (used in reassignment conflicts)."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT g.id, g.name, s.code AS stream_code "
            "FROM public.groups AS g "
            "JOIN public.streams AS s ON s.id = g.stream_id "
            "WHERE g.id = %s",
            (group_id,),
        )
        return await cur.fetchone()


async def _load_teachers_for_groups(
    conn: AsyncConnection[dict[str, Any]],
    group_ids: list[UUID],
) -> dict[UUID, list[TeacherRef]]:
    if not group_ids:
        return {}
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT tg.group_id, p.id, p.full_name, p.email "
            "FROM public.teacher_groups AS tg "
            "JOIN public.profiles AS p ON p.id = tg.teacher_id "
            "WHERE tg.group_id = ANY(%s) "
            "ORDER BY p.full_name ASC, p.email ASC",
            (group_ids,),
        )
        rows = await cur.fetchall()
    result: dict[UUID, list[TeacherRef]] = {}
    for row in rows:
        result.setdefault(row["group_id"], []).append(
            TeacherRef(id=row["id"], full_name=row["full_name"], email=row["email"])
        )
    return result


async def list_groups(
    conn: AsyncConnection[dict[str, Any]],
    *,
    stream_id: UUID | None = None,
    include_inactive: bool = False,
    allowed_group_ids: set[UUID] | None = None,
) -> list[GroupDetailResponse]:
    """List groups with stream metadata, teachers, and student/preassigned counts."""
    if allowed_group_ids is not None and not allowed_group_ids:
        return []

    conditions: list[sql.Composable] = []
    params: list[Any] = []
    if stream_id is not None:
        conditions.append(sql.SQL("g.stream_id = %s"))
        params.append(stream_id)
    if not include_inactive:
        conditions.append(sql.SQL("g.is_active = TRUE"))
    if allowed_group_ids is not None:
        conditions.append(sql.SQL("g.id = ANY(%s)"))
        params.append(list(allowed_group_ids))

    where_sql = (
        sql.SQL("WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = sql.SQL(
        "SELECT g.id, g.stream_id, s.code AS stream_code, s.name AS stream_name, "
        "s.content_slug, s.is_archived, g.name, g.is_active, g.created_at, "
        "(SELECT COUNT(*) FROM public.profiles AS p "
        "  WHERE p.group_id = g.id AND p.role = 'student') AS students_count, "
        "(SELECT COUNT(*) FROM public.preassigned_students AS ps "
        "  WHERE ps.group_id = g.id AND NOT EXISTS ("
        "    SELECT 1 FROM public.profiles AS p2 "
        "    WHERE lower(trim(p2.email)) = lower(trim(ps.email))"
        "  )) AS preassigned_count "
        "FROM public.groups AS g "
        "JOIN public.streams AS s ON s.id = g.stream_id "
        "{where} "
        "ORDER BY s.is_archived ASC, s.code ASC, g.name ASC"
    ).format(where=where_sql)
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        rows = await cur.fetchall()

    teachers_map = await _load_teachers_for_groups(conn, [row["id"] for row in rows])
    return [
        GroupDetailResponse(
            id=row["id"],
            stream_id=row["stream_id"],
            stream_code=row["stream_code"],
            stream_name=row["stream_name"],
            content_slug=row["content_slug"],
            is_archived=bool(row["is_archived"]),
            name=row["name"],
            is_active=bool(row["is_active"]),
            created_at=row["created_at"],
            teachers=teachers_map.get(row["id"], []),
            students_count=int(row["students_count"]),
            preassigned_count=int(row["preassigned_count"]),
        )
        for row in rows
    ]


async def get_group_detail_by_id(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
) -> GroupDetailResponse | None:
    """Fetch full details for a single group by ID."""
    groups = await list_groups(conn, include_inactive=True, allowed_group_ids={group_id})
    return groups[0] if groups else None


async def list_stream_groups_minimal(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
) -> list[dict[str, Any]]:
    """Fetch minimal group metadata for all groups in a stream."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, name, is_active FROM public.groups WHERE stream_id = %s ORDER BY name ASC",
            (stream_id,),
        )
        return await cur.fetchall()


async def fetch_invalid_teacher_ids(
    conn: AsyncConnection[dict[str, Any]],
    teacher_ids: list[UUID],
) -> list[UUID]:
    """Return any IDs that do not correspond to a teacher or superadmin profile."""
    if not teacher_ids:
        return []
    unique_ids = list(dict.fromkeys(teacher_ids))
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id FROM public.profiles "
            "WHERE id = ANY(%s) AND role IN ('teacher', 'superadmin')",
            (unique_ids,),
        )
        rows = await cur.fetchall()
    valid_ids = {row["id"] for row in rows}
    return [tid for tid in unique_ids if tid not in valid_ids]


async def create_group(
    conn: AsyncConnection[dict[str, Any]],
    *,
    stream_id: UUID,
    name: str,
    is_active: bool,
    teacher_ids: list[UUID],
) -> UUID:
    """Insert a group and its teacher_groups links (caller manages transaction)."""
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.groups (stream_id, name, is_active) "
            "VALUES (%s, %s, %s) RETURNING id",
            (stream_id, name, is_active),
        )
        row = await cur.fetchone()
    assert row is not None
    group_id: UUID = row["id"]

    for teacher_id in dict.fromkeys(teacher_ids):
        async with conn.cursor() as cur:
            await cur.execute(
                "INSERT INTO public.teacher_groups (teacher_id, group_id) VALUES (%s, %s) "
                "ON CONFLICT (teacher_id, group_id) DO NOTHING",
                (teacher_id, group_id),
            )
    return group_id


async def create_group_if_missing(
    conn: AsyncConnection[dict[str, Any]],
    *,
    stream_id: UUID,
    name: str,
    teacher_id: UUID | None,
) -> tuple[UUID, bool]:
    """Create a group case-insensitively inside a stream if absent; returns (id, created)."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id FROM public.groups "
            "WHERE stream_id = %s AND lower(trim(name)) = lower(trim(%s)) "
            "LIMIT 1",
            (stream_id, name),
        )
        existing = await cur.fetchone()
    if existing is not None:
        return existing["id"], False

    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.groups (stream_id, name, is_active) "
            "VALUES (%s, %s, TRUE) "
            "ON CONFLICT DO NOTHING "
            "RETURNING id",
            (stream_id, name),
        )
        inserted = await cur.fetchone()

    if inserted is None:
        async with conn.cursor() as cur:
            await cur.execute(
                "SELECT id FROM public.groups "
                "WHERE stream_id = %s AND lower(trim(name)) = lower(trim(%s)) "
                "LIMIT 1",
                (stream_id, name),
            )
            winner = await cur.fetchone()
        assert winner is not None
        return winner["id"], False

    group_id: UUID = inserted["id"]
    if teacher_id is not None:
        async with conn.cursor() as cur:
            await cur.execute(
                "INSERT INTO public.teacher_groups (teacher_id, group_id) VALUES (%s, %s) "
                "ON CONFLICT (teacher_id, group_id) DO NOTHING",
                (teacher_id, group_id),
            )
    return group_id, True


async def update_group(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
    updates: dict[str, Any],
    teacher_ids: list[UUID] | None,
) -> bool:
    """Update group fields and optionally replace teacher_groups (caller manages transaction)."""
    allowed = {"name", "is_active"}
    filtered = {k: v for k, v in updates.items() if k in allowed}

    if filtered:
        set_clauses = sql.SQL(", ").join(
            sql.SQL("{} = %s").format(sql.Identifier(col)) for col in filtered
        )
        params = [*filtered.values(), group_id]
        query = sql.SQL("UPDATE public.groups SET {sets} WHERE id = %s RETURNING id").format(
            sets=set_clauses
        )
        async with conn.cursor() as cur:
            await cur.execute(query, tuple(params))
            row = await cur.fetchone()
        if row is None:
            return False
    else:
        async with conn.cursor() as cur:
            await cur.execute("SELECT id FROM public.groups WHERE id = %s", (group_id,))
            if await cur.fetchone() is None:
                return False

    if teacher_ids is not None:
        async with conn.cursor() as cur:
            await cur.execute(
                "DELETE FROM public.teacher_groups WHERE group_id = %s",
                (group_id,),
            )
        for teacher_id in dict.fromkeys(teacher_ids):
            async with conn.cursor() as cur:
                await cur.execute(
                    "INSERT INTO public.teacher_groups (teacher_id, group_id) VALUES (%s, %s) "
                    "ON CONFLICT (teacher_id, group_id) DO NOTHING",
                    (teacher_id, group_id),
                )
    return True


async def count_group_blocking_refs(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
) -> tuple[int, int]:
    """Return (assigned_students_count, defense_session_links_count) blocking deletion."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT "
            "(SELECT COUNT(*) FROM public.profiles WHERE group_id = %s) AS profiles_count, "
            "(SELECT COUNT(*) FROM public.defense_session_groups "
            " WHERE group_id = %s) AS sessions_count",
            (group_id, group_id),
        )
        row = await cur.fetchone()
    if row is None:
        return 0, 0
    return int(row["profiles_count"]), int(row["sessions_count"])


async def delete_group(conn: AsyncConnection[dict[str, Any]], group_id: UUID) -> bool:
    """Physically delete an unreferenced group."""
    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.groups WHERE id = %s RETURNING id",
            (group_id,),
        )
        row = await cur.fetchone()
    return row is not None
