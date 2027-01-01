"""Parameterized PostgreSQL queries for defense bookings and queue slot allocation."""

from typing import Any
from uuid import UUID

from psycopg import sql

from app.infra.db import DbConn


async def list_student_bookings_for_sessions(
    conn: DbConn,
    *,
    student_id: UUID,
    session_ids: list[UUID],
) -> dict[UUID, list[dict[str, Any]]]:
    """Fetch only the student's own non-cancelled bookings keyed by session_id."""
    if not session_ids:
        return {}
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT db.id, db.session_id, db.queue_position, db.status, db.grade, "
            "sa.id AS assignment_id, sa.work_type, sa.title AS assignment_title, sa.max_grade "
            "FROM public.defense_bookings AS db "
            "JOIN public.stream_assignments AS sa ON sa.id = db.assignment_id "
            "WHERE db.student_id = %s "
            "  AND db.session_id = ANY(%s) "
            "  AND db.status <> 'cancelled' "
            "ORDER BY db.queue_position ASC",
            (student_id, session_ids),
        )
        rows = await cur.fetchall()
    result: dict[UUID, list[dict[str, Any]]] = {}
    for row in rows:
        result.setdefault(row["session_id"], []).append(row)
    return result


async def list_session_table_rows(
    conn: DbConn,
    session_id: UUID,
) -> list[dict[str, Any]]:
    """Fetch all non-cancelled tickets for the teacher session table ordered by queue_position."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT db.id, db.session_id, db.queue_position, db.status, "
            "db.student_id, p.full_name AS student_name, p.email AS student_email, "
            "p.group_id, g.name AS group_name, "
            "sa.id AS assignment_id, sa.work_type, sa.title AS assignment_title, "
            "sa.max_grade, sa.moodle_assignment_id, "
            "db.grade, db.graded_at, db.teacher_note, "
            "dbms.synced_grade AS moodle_synced_grade, dbms.synced_at AS moodle_synced_at, "
            "db.created_at, db.updated_at "
            "FROM public.defense_bookings AS db "
            "JOIN public.profiles AS p ON p.id = db.student_id "
            "LEFT JOIN public.groups AS g ON g.id = p.group_id "
            "JOIN public.stream_assignments AS sa ON sa.id = db.assignment_id "
            "LEFT JOIN public.defense_booking_moodle_sync AS dbms ON dbms.booking_id = db.id "
            "WHERE db.session_id = %s AND db.status <> 'cancelled' "
            "ORDER BY db.queue_position ASC",
            (session_id,),
        )
        return await cur.fetchall()


async def get_booking_detail(
    conn: DbConn,
    booking_id: UUID,
) -> dict[str, Any] | None:
    """Fetch full booking detail joined with session, student, group, and assignment metadata."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT db.id, db.session_id, db.student_id, db.assignment_id, "
            "db.queue_position, db.status, db.grade, db.graded_at, db.teacher_note, "
            "dbms.synced_grade AS moodle_synced_grade, dbms.synced_at AS moodle_synced_at, "
            "db.created_at, db.updated_at, "
            "ds.teacher_id AS session_teacher_id, ds.stream_id AS session_stream_id, "
            "ds.status AS session_status, ds.starts_at AS session_starts_at, "
            "ds.ends_at AS session_ends_at, ds.avg_duration_min AS session_avg_duration_min, "
            "ds.max_tickets AS session_max_tickets, "
            "p.full_name AS student_name, p.email AS student_email, "
            "p.group_id, g.name AS group_name, "
            "sa.work_type, sa.title AS assignment_title, sa.max_grade, sa.moodle_assignment_id "
            "FROM public.defense_bookings AS db "
            "JOIN public.defense_sessions AS ds ON ds.id = db.session_id "
            "JOIN public.profiles AS p ON p.id = db.student_id "
            "LEFT JOIN public.groups AS g ON g.id = p.group_id "
            "JOIN public.stream_assignments AS sa ON sa.id = db.assignment_id "
            "LEFT JOIN public.defense_booking_moodle_sync AS dbms ON dbms.booking_id = db.id "
            "WHERE db.id = %s",
            (booking_id,),
        )
        return await cur.fetchone()


async def fetch_stream_assignments(
    conn: DbConn,
    stream_id: UUID,
    assignment_ids: list[UUID],
) -> dict[UUID, dict[str, Any]]:
    """Fetch assignments belonging to stream_id keyed by assignment ID."""
    if not assignment_ids:
        return {}
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, work_type, title, max_grade, is_active "
            "FROM public.stream_assignments "
            "WHERE stream_id = %s AND id = ANY(%s)",
            (stream_id, assignment_ids),
        )
        rows = await cur.fetchall()
    return {row["id"]: row for row in rows}


async def get_student_profile_with_stream(
    conn: DbConn,
    student_id: UUID,
) -> dict[str, Any] | None:
    """Fetch minimal student profile with resolved group/stream for manual enrollment."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT p.id, p.full_name, p.email, p.role, p.group_id, g.name AS group_name, "
            "g.stream_id, g.is_active AS group_is_active "
            "FROM public.profiles AS p "
            "LEFT JOIN public.groups AS g ON g.id = p.group_id "
            "WHERE p.id = %s",
            (student_id,),
        )
        return await cur.fetchone()


async def count_student_session_bookings(
    conn: DbConn,
    session_id: UUID,
    student_id: UUID,
) -> int:
    """Count non-cancelled bookings held by student_id in session_id."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT COUNT(*) AS cnt FROM public.defense_bookings "
            "WHERE session_id = %s AND student_id = %s AND status <> 'cancelled'",
            (session_id, student_id),
        )
        row = await cur.fetchone()
    return int(row["cnt"]) if row is not None else 0


async def find_student_blocking_assignments(
    conn: DbConn,
    student_id: UUID,
    assignment_ids: list[UUID],
) -> dict[UUID, str]:
    """Return {assignment_id: status} for active or completed bookings held by student_id."""
    if not assignment_ids:
        return {}
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT assignment_id, status FROM public.defense_bookings "
            "WHERE student_id = %s "
            "  AND assignment_id = ANY(%s) "
            "  AND status IN ('active', 'completed')",
            (student_id, assignment_ids),
        )
        rows = await cur.fetchall()
    return {row["assignment_id"]: str(row["status"]) for row in rows}


async def find_lowest_free_positions(
    conn: DbConn,
    session_id: UUID,
    max_tickets: int,
    limit: int,
) -> list[int]:
    """Find the lowest available queue positions in [1..max_tickets] (caller holds FOR UPDATE)."""
    if limit <= 0:
        return []
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT gs.pos "
            "FROM generate_series(1, %s) AS gs(pos) "
            "LEFT JOIN public.defense_bookings AS db "
            "  ON db.session_id = %s "
            " AND db.queue_position = gs.pos "
            " AND db.status <> 'cancelled' "
            "WHERE db.id IS NULL "
            "ORDER BY gs.pos ASC "
            "LIMIT %s",
            (max_tickets, session_id, limit),
        )
        rows = await cur.fetchall()
    return [int(row["pos"]) for row in rows]


async def get_booking_at_position(
    conn: DbConn,
    session_id: UUID,
    position: int,
) -> dict[str, Any] | None:
    """Return non-cancelled booking occupying position in session_id, or None."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, queue_position, status "
            "FROM public.defense_bookings "
            "WHERE session_id = %s AND queue_position = %s AND status <> 'cancelled'",
            (session_id, position),
        )
        return await cur.fetchone()


async def insert_bookings(
    conn: DbConn,
    *,
    session_id: UUID,
    student_id: UUID,
    entries: list[tuple[UUID, int]],
    teacher_note: str = "",
) -> list[dict[str, Any]]:
    """Insert (assignment_id, queue_position) booking rows and return them ordered by position."""
    created: list[dict[str, Any]] = []
    for assignment_id, queue_position in entries:
        async with conn.cursor() as cur:
            await cur.execute(
                "INSERT INTO public.defense_bookings "
                "(session_id, student_id, assignment_id, queue_position, status, teacher_note) "
                "VALUES (%s, %s, %s, %s, 'active', %s) "
                "RETURNING id, session_id, student_id, assignment_id, queue_position, status, "
                "grade, graded_at, teacher_note, created_at, updated_at",
                (session_id, student_id, assignment_id, queue_position, teacher_note),
            )
            row = await cur.fetchone()
        assert row is not None
        created.append(row)
    return created


async def cancel_booking(
    conn: DbConn,
    booking_id: UUID,
    *,
    require_active: bool = False,
) -> bool:
    """Transition a booking to cancelled (frees its queue slot)."""
    query = (
        "UPDATE public.defense_bookings "
        "SET status = 'cancelled', cancelled_at = now() "
        "WHERE id = %s AND status = 'active' "
        "RETURNING id"
        if require_active
        else "UPDATE public.defense_bookings "
        "SET status = 'cancelled', cancelled_at = now() "
        "WHERE id = %s AND status <> 'cancelled' "
        "RETURNING id"
    )
    async with conn.cursor() as cur:
        await cur.execute(query, (booking_id,))
        return (await cur.fetchone()) is not None


async def update_booking(
    conn: DbConn,
    booking_id: UUID,
    updates: dict[str, Any],
) -> bool:
    """Update explicit fields on a defense booking."""
    allowed = {"status", "grade", "graded_at", "teacher_note", "cancelled_at"}
    filtered = {k: v for k, v in updates.items() if k in allowed}
    if not filtered:
        return True
    set_clauses = sql.SQL(", ").join(
        sql.SQL("{} = %s").format(sql.Identifier(col)) for col in filtered
    )
    params = [*filtered.values(), booking_id]
    query = sql.SQL(
        "UPDATE public.defense_bookings SET {sets} WHERE id = %s RETURNING id"
    ).format(sets=set_clauses)
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        return (await cur.fetchone()) is not None


async def get_session_bookings_by_ids(
    conn: DbConn,
    session_id: UUID,
    booking_ids: list[UUID],
) -> dict[UUID, dict[str, Any]]:
    """Return live status and grade rows for booking_ids inside session_id."""
    if not booking_ids:
        return {}
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, status, grade "
            "FROM public.defense_bookings "
            "WHERE session_id = %s AND id = ANY(%s)",
            (session_id, booking_ids),
        )
        rows = await cur.fetchall()
    return {row["id"]: row for row in rows}


async def move_or_swap_booking_position(
    conn: DbConn,
    *,
    booking_id: UUID,
    current_pos: int,
    target_pos: int,
    occupant_id: UUID | None,
    temp_pos: int,
) -> None:
    """Move a booking to a free slot, or swap two active bookings via a free temp slot."""
    async with conn.cursor() as cur:
        if occupant_id is None:
            await cur.execute(
                "UPDATE public.defense_bookings SET queue_position = %s WHERE id = %s",
                (target_pos, booking_id),
            )
            return

        # 3-step swap respects non-deferrable uq_occupied_queue_position & CHECK (>= 1)
        await cur.execute(
            "UPDATE public.defense_bookings SET queue_position = %s WHERE id = %s",
            (temp_pos, booking_id),
        )
        await cur.execute(
            "UPDATE public.defense_bookings SET queue_position = %s WHERE id = %s",
            (current_pos, occupant_id),
        )
        await cur.execute(
            "UPDATE public.defense_bookings SET queue_position = %s WHERE id = %s",
            (target_pos, booking_id),
        )


async def upsert_moodle_sync_records(
    conn: DbConn,
    records: list[tuple[UUID, float]],
) -> None:
    """Upsert 1:1 Moodle sync markers into defense_booking_moodle_sync."""
    if not records:
        return
    ordered = sorted(records, key=lambda pair: str(pair[0]))
    async with conn.cursor() as cur:
        for booking_id, synced_grade in ordered:
            await cur.execute(
                "INSERT INTO public.defense_booking_moodle_sync "
                "  (booking_id, synced_grade, synced_at) "
                "VALUES (%s, %s, now()) "
                "ON CONFLICT (booking_id) DO UPDATE SET "
                "  synced_grade = EXCLUDED.synced_grade, "
                "  synced_at = now()",
                (booking_id, synced_grade),
            )
