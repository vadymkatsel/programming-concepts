"""Parameterized PostgreSQL queries for streams, assignments, groups, and rosters."""

from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, sql

from app.modules.groups.schemas import (
    AssignmentStatus,
    GroupDetailResponse,
    GroupStudentResponse,
    StreamAssignmentResponse,
    StreamResponse,
    TeacherRef,
)


def _row_to_stream(row: dict[str, Any]) -> StreamResponse:
    return StreamResponse(
        id=row["id"],
        code=row["code"],
        name=row["name"],
        academic_term=row["academic_term"],
        content_slug=row["content_slug"],
        is_archived=bool(row["is_archived"]),
        created_at=row["created_at"],
        groups_count=int(row["groups_count"]),
        students_count=int(row["students_count"]),
    )


def _row_to_assignment(
    row: dict[str, Any],
    *,
    my_status: AssignmentStatus | None = None,
    my_grade: float | None = None,
) -> StreamAssignmentResponse:
    return StreamAssignmentResponse(
        id=row["id"],
        stream_id=row["stream_id"],
        work_type=row["work_type"],
        title=row["title"],
        moodle_assignment_id=row["moodle_assignment_id"],
        max_grade=float(row["max_grade"]),
        sort_order=int(row["sort_order"]),
        is_active=bool(row["is_active"]),
        created_at=row["created_at"],
        my_status=my_status,
        my_grade=my_grade,
    )


async def list_streams(
    conn: AsyncConnection[dict[str, Any]],
    *,
    include_archived: bool = False,
    allowed_stream_ids: set[UUID] | None = None,
) -> list[StreamResponse]:
    """List streams with group and student counts, optionally scoped to allowed_stream_ids."""
    if allowed_stream_ids is not None and not allowed_stream_ids:
        return []

    conditions: list[sql.Composable] = []
    params: list[Any] = []
    if not include_archived:
        conditions.append(sql.SQL("s.is_archived = FALSE"))
    if allowed_stream_ids is not None:
        conditions.append(sql.SQL("s.id = ANY(%s)"))
        params.append(list(allowed_stream_ids))

    where_sql = (
        sql.SQL("WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = sql.SQL(
        "SELECT s.id, s.code, s.name, s.academic_term, s.content_slug, s.is_archived, "
        "s.created_at, "
        "COUNT(DISTINCT g.id) AS groups_count, "
        "COUNT(DISTINCT p.id) AS students_count "
        "FROM public.streams AS s "
        "LEFT JOIN public.groups AS g ON g.stream_id = s.id "
        "LEFT JOIN public.profiles AS p ON p.group_id = g.id AND p.role = 'student' "
        "{where} "
        "GROUP BY s.id "
        "ORDER BY s.is_archived ASC, s.created_at DESC, s.code ASC"
    ).format(where=where_sql)
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        rows = await cur.fetchall()
    return [_row_to_stream(row) for row in rows]


async def get_stream_by_id(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
) -> StreamResponse | None:
    """Fetch a single stream with counts by ID."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT s.id, s.code, s.name, s.academic_term, s.content_slug, s.is_archived, "
            "s.created_at, "
            "COUNT(DISTINCT g.id) AS groups_count, "
            "COUNT(DISTINCT p.id) AS students_count "
            "FROM public.streams AS s "
            "LEFT JOIN public.groups AS g ON g.stream_id = s.id "
            "LEFT JOIN public.profiles AS p ON p.group_id = g.id AND p.role = 'student' "
            "WHERE s.id = %s "
            "GROUP BY s.id",
            (stream_id,),
        )
        row = await cur.fetchone()
    return _row_to_stream(row) if row is not None else None


async def stream_exists(conn: AsyncConnection[dict[str, Any]], stream_id: UUID) -> bool:
    """Return True if a stream with the given ID exists."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT EXISTS (SELECT 1 FROM public.streams WHERE id = %s) AS exists",
            (stream_id,),
        )
        row = await cur.fetchone()
    return bool(row and row["exists"])


async def create_stream(
    conn: AsyncConnection[dict[str, Any]],
    *,
    code: str,
    name: str,
    academic_term: str,
    content_slug: str | None,
) -> StreamResponse:
    """Insert a new stream and return it with zero counts."""
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.streams (code, name, academic_term, content_slug) "
            "VALUES (%s, %s, %s, %s) "
            "RETURNING id, code, name, academic_term, content_slug, is_archived, created_at",
            (code, name, academic_term, content_slug),
        )
        row = await cur.fetchone()
    assert row is not None
    return StreamResponse(
        id=row["id"],
        code=row["code"],
        name=row["name"],
        academic_term=row["academic_term"],
        content_slug=row["content_slug"],
        is_archived=bool(row["is_archived"]),
        created_at=row["created_at"],
        groups_count=0,
        students_count=0,
    )


async def update_stream(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
    updates: dict[str, Any],
) -> StreamResponse | None:
    """Update explicit fields on a stream and return the refreshed stream."""
    allowed = {"code", "name", "academic_term", "content_slug", "is_archived"}
    filtered = {k: v for k, v in updates.items() if k in allowed}
    if not filtered:
        return await get_stream_by_id(conn, stream_id)

    set_clauses = sql.SQL(", ").join(
        sql.SQL("{} = %s").format(sql.Identifier(col)) for col in filtered
    )
    params = [*filtered.values(), stream_id]
    query = sql.SQL("UPDATE public.streams SET {sets} WHERE id = %s RETURNING id").format(
        sets=set_clauses
    )
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        row = await cur.fetchone()
    if row is None:
        return None
    return await get_stream_by_id(conn, stream_id)


async def delete_stream(conn: AsyncConnection[dict[str, Any]], stream_id: UUID) -> bool:
    """Physically delete a stream. Raises ForeignKeyViolation if referenced."""
    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.streams WHERE id = %s RETURNING id",
            (stream_id,),
        )
        row = await cur.fetchone()
    return row is not None


async def get_group_stream_id(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
) -> UUID | None:
    """Return stream_id for the given group_id, or None if group does not exist."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT stream_id FROM public.groups WHERE id = %s",
            (group_id,),
        )
        row = await cur.fetchone()
    return row["stream_id"] if row is not None else None


async def list_stream_assignments(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
    *,
    include_inactive: bool = False,
    student_id: UUID | None = None,
) -> list[StreamAssignmentResponse]:
    """List assignments for a stream, optionally enriched with student booking status/grade."""
    active_sql = sql.SQL("") if include_inactive else sql.SQL("AND is_active = TRUE ")
    query = sql.SQL(
        "SELECT id, stream_id, work_type, title, moodle_assignment_id, max_grade, "
        "sort_order, is_active, created_at "
        "FROM public.stream_assignments "
        "WHERE stream_id = %s {active}"
        "ORDER BY sort_order ASC, created_at ASC, title ASC"
    ).format(active=active_sql)
    async with conn.cursor() as cur:
        await cur.execute(query, (stream_id,))
        rows = await cur.fetchall()

    if not rows or student_id is None:
        return [_row_to_assignment(row) for row in rows]

    assignment_ids = [row["id"] for row in rows]
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT DISTINCT ON (assignment_id) assignment_id, status, grade "
            "FROM public.defense_bookings "
            "WHERE student_id = %s AND assignment_id = ANY(%s) AND status <> 'cancelled' "
            "ORDER BY assignment_id, "
            "CASE status "
            "  WHEN 'completed' THEN 1 "
            "  WHEN 'active' THEN 2 "
            "  WHEN 'failed' THEN 3 "
            "  ELSE 4 "
            "END ASC, "
            "updated_at DESC",
            (student_id, assignment_ids),
        )
        booking_rows = await cur.fetchall()

    bookings_by_assignment: dict[UUID, dict[str, Any]] = {
        row["assignment_id"]: row for row in booking_rows
    }
    result: list[StreamAssignmentResponse] = []
    for row in rows:
        booking = bookings_by_assignment.get(row["id"])
        if booking is None:
            result.append(_row_to_assignment(row, my_status="none", my_grade=None))
        else:
            grade_val = float(booking["grade"]) if booking["grade"] is not None else None
            result.append(
                _row_to_assignment(row, my_status=booking["status"], my_grade=grade_val)
            )
    return result


async def get_assignment_by_id(
    conn: AsyncConnection[dict[str, Any]],
    assignment_id: UUID,
) -> StreamAssignmentResponse | None:
    """Fetch a single assignment by ID."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, stream_id, work_type, title, moodle_assignment_id, max_grade, "
            "sort_order, is_active, created_at "
            "FROM public.stream_assignments "
            "WHERE id = %s",
            (assignment_id,),
        )
        row = await cur.fetchone()
    return _row_to_assignment(row) if row is not None else None


async def create_assignment(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
    *,
    work_type: str,
    title: str,
    moodle_assignment_id: int | None,
    max_grade: float,
    sort_order: int,
    is_active: bool,
) -> StreamAssignmentResponse:
    """Insert a new stream assignment."""
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.stream_assignments "
            "(stream_id, work_type, title, moodle_assignment_id, max_grade, sort_order, is_active) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) "
            "RETURNING id, stream_id, work_type, title, moodle_assignment_id, max_grade, "
            "sort_order, is_active, created_at",
            (stream_id, work_type, title, moodle_assignment_id, max_grade, sort_order, is_active),
        )
        row = await cur.fetchone()
    assert row is not None
    return _row_to_assignment(row)


async def update_assignment(
    conn: AsyncConnection[dict[str, Any]],
    assignment_id: UUID,
    updates: dict[str, Any],
) -> StreamAssignmentResponse | None:
    """Update explicit fields on a stream assignment."""
    allowed = {
        "work_type",
        "title",
        "moodle_assignment_id",
        "max_grade",
        "sort_order",
        "is_active",
    }
    filtered = {k: v for k, v in updates.items() if k in allowed}
    if not filtered:
        return await get_assignment_by_id(conn, assignment_id)

    set_clauses = sql.SQL(", ").join(
        sql.SQL("{} = %s").format(sql.Identifier(col)) for col in filtered
    )
    params = [*filtered.values(), assignment_id]
    query = sql.SQL(
        "UPDATE public.stream_assignments SET {sets} "
        "WHERE id = %s "
        "RETURNING id, stream_id, work_type, title, moodle_assignment_id, max_grade, "
        "sort_order, is_active, created_at"
    ).format(sets=set_clauses)
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        row = await cur.fetchone()
    return _row_to_assignment(row) if row is not None else None


async def delete_assignment(conn: AsyncConnection[dict[str, Any]], assignment_id: UUID) -> bool:
    """Physically delete a stream assignment. Raises ForeignKeyViolation if referenced."""
    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.stream_assignments WHERE id = %s RETURNING id",
            (assignment_id,),
        )
        row = await cur.fetchone()
    return row is not None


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


async def is_email_in_whitelist(conn: AsyncConnection[dict[str, Any]], email: str) -> bool:
    """Return True if normalized email is present in public.allowed_emails."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT EXISTS ("
            "SELECT 1 FROM public.allowed_emails WHERE lower(trim(email)) = %s"
            ") AS is_allowed",
            (email,),
        )
        row = await cur.fetchone()
    return bool(row and row["is_allowed"])


async def list_group_students(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
) -> list[GroupStudentResponse]:
    """Return registered students and pending preassigned emails for a group."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT p.id AS profile_id, p.email, p.full_name, p.group_id "
            "FROM public.profiles AS p "
            "WHERE p.group_id = %s AND p.role = 'student' "
            "ORDER BY p.full_name ASC, p.email ASC",
            (group_id,),
        )
        registered_rows = await cur.fetchall()

    registered_emails = {row["email"].strip().lower() for row in registered_rows}
    students = [
        GroupStudentResponse(
            email=row["email"],
            full_name=row["full_name"],
            profile_id=row["profile_id"],
            group_id=row["group_id"],
            status="registered",
        )
        for row in registered_rows
    ]

    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT email, full_name, group_id "
            "FROM public.preassigned_students "
            "WHERE group_id = %s "
            "ORDER BY full_name ASC, email ASC",
            (group_id,),
        )
        preassigned_rows = await cur.fetchall()

    for row in preassigned_rows:
        norm_email = row["email"].strip().lower()
        if norm_email in registered_emails:
            continue
        students.append(
            GroupStudentResponse(
                email=row["email"],
                full_name=row["full_name"],
                profile_id=None,
                group_id=row["group_id"],
                status="preassigned",
            )
        )

    students.sort(key=lambda item: (item.full_name.lower(), item.email.lower()))
    return students


async def get_profile_by_email(
    conn: AsyncConnection[dict[str, Any]],
    email: str,
) -> dict[str, Any] | None:
    """Fetch minimal profile row matching normalized email."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, email, full_name, role, group_id "
            "FROM public.profiles "
            "WHERE lower(trim(email)) = %s",
            (email,),
        )
        return await cur.fetchone()


async def assign_profile_to_group(
    conn: AsyncConnection[dict[str, Any]],
    profile_id: UUID,
    group_id: UUID,
    full_name: str,
) -> str:
    """Update profile.group_id (and fill full_name if empty). Returns resulting full_name."""
    async with conn.cursor() as cur:
        await cur.execute(
            "UPDATE public.profiles "
            "SET group_id = %s, "
            "full_name = CASE WHEN full_name = '' AND %s <> '' THEN %s ELSE full_name END "
            "WHERE id = %s "
            "RETURNING full_name",
            (group_id, full_name, full_name, profile_id),
        )
        row = await cur.fetchone()
    assert row is not None
    return str(row["full_name"])


async def get_preassigned_student_by_email(
    conn: AsyncConnection[dict[str, Any]],
    email: str,
) -> dict[str, Any] | None:
    """Fetch existing preassigned_students row matching normalized email."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT email, full_name, group_id "
            "FROM public.preassigned_students "
            "WHERE lower(trim(email)) = %s",
            (email,),
        )
        return await cur.fetchone()


async def upsert_preassigned_student(
    conn: AsyncConnection[dict[str, Any]],
    *,
    email: str,
    full_name: str,
    group_id: UUID,
) -> None:
    """Idempotently upsert a student email -> group mapping in preassigned_students."""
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
            (email, full_name, group_id),
        )


async def detach_profile_from_group(
    conn: AsyncConnection[dict[str, Any]],
    profile_id: UUID,
) -> None:
    """Set profile.group_id = NULL (moves student to Listener, keeping defense history)."""
    async with conn.cursor() as cur:
        await cur.execute(
            "UPDATE public.profiles SET group_id = NULL WHERE id = %s",
            (profile_id,),
        )


async def delete_preassigned_student_in_group(
    conn: AsyncConnection[dict[str, Any]],
    email: str,
    group_id: UUID,
) -> bool:
    """Delete a preassigned_students row matching email and group_id."""
    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.preassigned_students "
            "WHERE lower(trim(email)) = %s AND group_id = %s "
            "RETURNING email",
            (email, group_id),
        )
        row = await cur.fetchone()
    return row is not None
