"""Parameterized PostgreSQL queries for defense sessions and session group links."""

from typing import Any
from uuid import UUID

from psycopg import sql

from app.infra.db import DbConn
from app.modules.defenses.schemas import DefenseGroupRef


async def _load_groups_for_sessions(
    conn: DbConn,
    session_ids: list[UUID],
) -> dict[UUID, list[DefenseGroupRef]]:
    if not session_ids:
        return {}
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT dsg.session_id, g.id, g.name, s.code AS stream_code "
            "FROM public.defense_session_groups AS dsg "
            "JOIN public.groups AS g ON g.id = dsg.group_id "
            "JOIN public.streams AS s ON s.id = g.stream_id "
            "WHERE dsg.session_id = ANY(%s) "
            "ORDER BY g.name ASC",
            (session_ids,),
        )
        rows = await cur.fetchall()
    result: dict[UUID, list[DefenseGroupRef]] = {}
    for row in rows:
        result.setdefault(row["session_id"], []).append(
            DefenseGroupRef(
                id=row["id"],
                name=str(row["name"]),
                stream_code=str(row["stream_code"]),
            )
        )
    return result


async def list_sessions_for_student(
    conn: DbConn,
    *,
    student_id: UUID,
    group_id: UUID | None,
) -> list[dict[str, Any]]:
    """Fetch open sessions for student's active group plus any session with student's bookings."""
    conditions: list[sql.Composable] = [
        sql.SQL(
            "EXISTS ("
            "  SELECT 1 FROM public.defense_bookings AS db_own "
            "  WHERE db_own.session_id = ds.id "
            "    AND db_own.student_id = %s "
            "    AND db_own.status <> 'cancelled'"
            ")"
        )
    ]
    params: list[Any] = [student_id]

    if group_id is not None:
        conditions.append(
            sql.SQL(
                "(ds.status = 'open' AND ds.ends_at > now() AND s.is_archived = FALSE AND EXISTS ("
                "  SELECT 1 FROM public.defense_session_groups AS dsg_own "
                "  JOIN public.groups AS g_own ON g_own.id = dsg_own.group_id "
                "  WHERE dsg_own.session_id = ds.id "
                "    AND dsg_own.group_id = %s "
                "    AND g_own.is_active = TRUE"
                "))"
            )
        )
        params.append(group_id)

    where_sql = sql.SQL(" OR ").join(conditions)
    query = sql.SQL(
        "SELECT ds.id, ds.teacher_id, t.full_name AS teacher_name, "
        "ds.stream_id, s.code AS stream_code, s.name AS stream_name, s.moodle_course_id, "
        "ds.title, ds.description, ds.location_or_link, "
        "ds.starts_at, ds.ends_at, ds.avg_duration_min, "
        "ds.max_tickets, ds.max_tickets_per_student, ds.status, "
        "(SELECT COUNT(*) FROM public.defense_bookings AS db_cnt "
        "  WHERE db_cnt.session_id = ds.id AND db_cnt.status <> 'cancelled') AS occupied_count "
        "FROM public.defense_sessions AS ds "
        "JOIN public.streams AS s ON s.id = ds.stream_id "
        "JOIN public.profiles AS t ON t.id = ds.teacher_id "
        "WHERE ({where}) "
        "ORDER BY ds.starts_at ASC, ds.created_at ASC"
    ).format(where=where_sql)
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        rows = await cur.fetchall()

    groups_map = await _load_groups_for_sessions(conn, [row["id"] for row in rows])
    for row in rows:
        row["groups"] = groups_map.get(row["id"], [])
    return rows


async def list_sessions_for_staff(
    conn: DbConn,
    *,
    teacher_id: UUID | None = None,
    stream_id: UUID | None = None,
    status: str | None = None,
) -> list[dict[str, Any]]:
    """Fetch defense sessions for teacher/superadmin with optional filters."""
    conditions: list[sql.Composable] = []
    params: list[Any] = []
    if teacher_id is not None:
        conditions.append(sql.SQL("ds.teacher_id = %s"))
        params.append(teacher_id)
    if stream_id is not None:
        conditions.append(sql.SQL("ds.stream_id = %s"))
        params.append(stream_id)
    if status is not None:
        conditions.append(sql.SQL("ds.status = %s"))
        params.append(status)

    where_sql = (
        sql.SQL("WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = sql.SQL(
        "SELECT ds.id, ds.teacher_id, t.full_name AS teacher_name, "
        "ds.stream_id, s.code AS stream_code, s.name AS stream_name, s.moodle_course_id, "
        "ds.title, ds.description, ds.location_or_link, "
        "ds.starts_at, ds.ends_at, ds.avg_duration_min, "
        "ds.max_tickets, ds.max_tickets_per_student, ds.status, "
        "(SELECT COUNT(*) FROM public.defense_bookings AS db_cnt "
        "  WHERE db_cnt.session_id = ds.id AND db_cnt.status <> 'cancelled') AS occupied_count "
        "FROM public.defense_sessions AS ds "
        "JOIN public.streams AS s ON s.id = ds.stream_id "
        "JOIN public.profiles AS t ON t.id = ds.teacher_id "
        "{where} "
        "ORDER BY ds.starts_at DESC, ds.created_at DESC"
    ).format(where=where_sql)
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        rows = await cur.fetchall()

    groups_map = await _load_groups_for_sessions(conn, [row["id"] for row in rows])
    for row in rows:
        row["groups"] = groups_map.get(row["id"], [])
    return rows


async def get_session_by_id(
    conn: DbConn,
    session_id: UUID,
) -> dict[str, Any] | None:
    """Fetch a single defense session with teacher, stream, groups, and occupied count."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT ds.id, ds.teacher_id, t.full_name AS teacher_name, "
            "ds.stream_id, s.code AS stream_code, s.name AS stream_name, s.moodle_course_id, "
            "ds.title, ds.description, ds.location_or_link, "
            "ds.starts_at, ds.ends_at, ds.avg_duration_min, "
            "ds.max_tickets, ds.max_tickets_per_student, ds.status, "
            "(SELECT COUNT(*) FROM public.defense_bookings AS db_cnt "
            "  WHERE db_cnt.session_id = ds.id AND db_cnt.status <> 'cancelled') "
            "  AS occupied_count "
            "FROM public.defense_sessions AS ds "
            "JOIN public.streams AS s ON s.id = ds.stream_id "
            "JOIN public.profiles AS t ON t.id = ds.teacher_id "
            "WHERE ds.id = %s",
            (session_id,),
        )
        row = await cur.fetchone()
    if row is None:
        return None
    groups_map = await _load_groups_for_sessions(conn, [row["id"]])
    row["groups"] = groups_map.get(row["id"], [])
    return row


async def lock_session_for_update(
    conn: DbConn,
    session_id: UUID,
) -> dict[str, Any] | None:
    """Lock a defense_sessions row FOR UPDATE inside an active transaction."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT ds.id, ds.teacher_id, ds.stream_id, ds.title, ds.description, "
            "ds.location_or_link, ds.starts_at, ds.ends_at, ds.avg_duration_min, "
            "ds.max_tickets, ds.max_tickets_per_student, ds.status, "
            "s.is_archived AS stream_is_archived "
            "FROM public.defense_sessions AS ds "
            "JOIN public.streams AS s ON s.id = ds.stream_id "
            "WHERE ds.id = %s "
            "FOR UPDATE OF ds",
            (session_id,),
        )
        return await cur.fetchone()


async def lock_sessions_for_update(
    conn: DbConn,
    session_ids: list[UUID],
) -> dict[UUID, dict[str, Any]]:
    """Lock multiple defense_sessions rows in deterministic ID order (deadlock-free)."""
    if not session_ids:
        return {}
    ordered_ids = sorted(set(session_ids))
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, teacher_id, stream_id, title, description, location_or_link, "
            "starts_at, ends_at, avg_duration_min, max_tickets, max_tickets_per_student, status "
            "FROM public.defense_sessions "
            "WHERE id = ANY(%s) "
            "ORDER BY id ASC "
            "FOR UPDATE",
            (ordered_ids,),
        )
        rows = await cur.fetchall()
    return {row["id"]: row for row in rows}


async def get_stream_info(
    conn: DbConn,
    stream_id: UUID,
) -> dict[str, Any] | None:
    """Return stream id and archive status, or None if not found."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, is_archived FROM public.streams WHERE id = %s",
            (stream_id,),
        )
        return await cur.fetchone()


async def fetch_groups_in_stream(
    conn: DbConn,
    stream_id: UUID,
    group_ids: list[UUID],
) -> set[UUID]:
    """Return the subset of group_ids that belong to stream_id."""
    if not group_ids:
        return set()
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id FROM public.groups "
            "WHERE stream_id = %s AND id = ANY(%s) AND is_active = TRUE",
            (stream_id, group_ids),
        )
        rows = await cur.fetchall()
    return {row["id"] for row in rows}


async def is_valid_staff_teacher(
    conn: DbConn,
    teacher_id: UUID,
) -> bool:
    """Return True if teacher_id belongs to a teacher or superadmin profile."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT EXISTS ("
            "  SELECT 1 FROM public.profiles "
            "  WHERE id = %s AND role IN ('teacher', 'superadmin')"
            ") AS ok",
            (teacher_id,),
        )
        row = await cur.fetchone()
    return bool(row and row["ok"])


async def is_group_linked_to_session(
    conn: DbConn,
    session_id: UUID,
    group_id: UUID,
) -> bool:
    """Return True if group_id is linked to session_id via defense_session_groups."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT EXISTS ("
            "  SELECT 1 FROM public.defense_session_groups AS dsg "
            "  JOIN public.groups AS g ON g.id = dsg.group_id "
            "  WHERE dsg.session_id = %s AND dsg.group_id = %s AND g.is_active = TRUE"
            ") AS ok",
            (session_id, group_id),
        )
        row = await cur.fetchone()
    return bool(row and row["ok"])


async def create_session(
    conn: DbConn,
    *,
    teacher_id: UUID,
    stream_id: UUID,
    group_ids: list[UUID],
    title: str,
    description: str,
    location_or_link: str,
    starts_at: Any,
    ends_at: Any,
    avg_duration_min: int,
    max_tickets: int,
    max_tickets_per_student: int,
    status: str,
) -> UUID:
    """Insert a defense session and its defense_session_groups rows."""
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.defense_sessions "
            "(teacher_id, stream_id, title, description, location_or_link, "
            " starts_at, ends_at, avg_duration_min, max_tickets, max_tickets_per_student, status) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) "
            "RETURNING id",
            (
                teacher_id,
                stream_id,
                title,
                description,
                location_or_link,
                starts_at,
                ends_at,
                avg_duration_min,
                max_tickets,
                max_tickets_per_student,
                status,
            ),
        )
        row = await cur.fetchone()
    assert row is not None
    session_id: UUID = row["id"]

    for group_id in group_ids:
        async with conn.cursor() as cur:
            await cur.execute(
                "INSERT INTO public.defense_session_groups (session_id, group_id) "
                "VALUES (%s, %s) ON CONFLICT (session_id, group_id) DO NOTHING",
                (session_id, group_id),
            )
    return session_id


async def update_session(
    conn: DbConn,
    session_id: UUID,
    updates: dict[str, Any],
    group_ids: list[UUID] | None,
) -> bool:
    """Update explicit defense_sessions columns and optionally replace linked groups."""
    allowed = {
        "title",
        "description",
        "location_or_link",
        "starts_at",
        "ends_at",
        "avg_duration_min",
        "max_tickets",
        "max_tickets_per_student",
        "status",
    }
    filtered = {k: v for k, v in updates.items() if k in allowed}

    if filtered:
        set_clauses = sql.SQL(", ").join(
            sql.SQL("{} = %s").format(sql.Identifier(col)) for col in filtered
        )
        params = [*filtered.values(), session_id]
        query = sql.SQL(
            "UPDATE public.defense_sessions SET {sets} WHERE id = %s RETURNING id"
        ).format(sets=set_clauses)
        async with conn.cursor() as cur:
            await cur.execute(query, tuple(params))
            if await cur.fetchone() is None:
                return False

    if group_ids is not None:
        async with conn.cursor() as cur:
            await cur.execute(
                "DELETE FROM public.defense_session_groups WHERE session_id = %s",
                (session_id,),
            )
        for group_id in group_ids:
            async with conn.cursor() as cur:
                await cur.execute(
                    "INSERT INTO public.defense_session_groups (session_id, group_id) "
                    "VALUES (%s, %s) ON CONFLICT (session_id, group_id) DO NOTHING",
                    (session_id, group_id),
                )
    return True


async def delete_session(
    conn: DbConn,
    session_id: UUID,
) -> bool:
    """Physically delete a defense session."""
    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.defense_sessions WHERE id = %s RETURNING id",
            (session_id,),
        )
        row = await cur.fetchone()
    return row is not None


async def count_non_cancelled_bookings(
    conn: DbConn,
    session_id: UUID,
) -> int:
    """Return number of non-cancelled tickets in a defense session."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT COUNT(*) AS cnt FROM public.defense_bookings "
            "WHERE session_id = %s AND status <> 'cancelled'",
            (session_id,),
        )
        row = await cur.fetchone()
    return int(row["cnt"]) if row is not None else 0


async def get_max_occupied_position(
    conn: DbConn,
    session_id: UUID,
) -> int:
    """Return the highest non-cancelled queue_position in a session (0 if empty)."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT COALESCE(MAX(queue_position), 0) AS max_pos "
            "FROM public.defense_bookings "
            "WHERE session_id = %s AND status <> 'cancelled'",
            (session_id,),
        )
        row = await cur.fetchone()
    return int(row["max_pos"]) if row is not None else 0
