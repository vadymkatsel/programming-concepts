"""Parameterized PostgreSQL queries for group rosters, preassigned students, and whitelists."""

from typing import Any
from uuid import UUID

from psycopg import AsyncConnection

from app.modules.groups.schemas import GroupStudentResponse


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


async def get_whitelisted_emails(
    conn: AsyncConnection[dict[str, Any]],
    emails: list[str],
) -> set[str]:
    """Batch-check which normalized emails exist in public.allowed_emails."""
    if not emails:
        return set()
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT lower(trim(email)) AS norm_email "
            "FROM public.allowed_emails "
            "WHERE lower(trim(email)) = ANY(%s)",
            (emails,),
        )
        rows = await cur.fetchall()
    return {str(row["norm_email"]) for row in rows}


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
    *,
    for_update: bool = False,
) -> dict[str, Any] | None:
    """Fetch minimal profile row matching normalized email."""
    query = (
        "SELECT id, email, full_name, role, group_id "
        "FROM public.profiles "
        "WHERE lower(trim(email)) = %s "
        "FOR UPDATE"
        if for_update
        else "SELECT id, email, full_name, role, group_id "
        "FROM public.profiles "
        "WHERE lower(trim(email)) = %s"
    )
    async with conn.cursor() as cur:
        await cur.execute(query, (email,))
        return await cur.fetchone()


async def get_profiles_by_emails(
    conn: AsyncConnection[dict[str, Any]],
    emails: list[str],
) -> dict[str, dict[str, Any]]:
    """Batch-fetch profiles keyed by normalized email."""
    if not emails:
        return {}
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, lower(trim(email)) AS norm_email, email, full_name, role, group_id "
            "FROM public.profiles "
            "WHERE lower(trim(email)) = ANY(%s)",
            (emails,),
        )
        rows = await cur.fetchall()
    return {str(row["norm_email"]): row for row in rows}


async def assign_profile_to_group(
    conn: AsyncConnection[dict[str, Any]],
    profile_id: UUID,
    group_id: UUID,
    full_name: str,
) -> str | None:
    """Update student profile.group_id (fills empty full_name). Returns full_name or None."""
    async with conn.cursor() as cur:
        await cur.execute(
            "UPDATE public.profiles "
            "SET group_id = %s, "
            "full_name = CASE WHEN full_name = '' AND %s <> '' THEN %s ELSE full_name END "
            "WHERE id = %s AND role = 'student' "
            "RETURNING full_name",
            (group_id, full_name, full_name, profile_id),
        )
        row = await cur.fetchone()
    return str(row["full_name"]) if row is not None else None


async def bulk_assign_profiles_to_groups(
    conn: AsyncConnection[dict[str, Any]],
    rows: list[tuple[UUID, UUID, str]],
    *,
    accessible_group_ids: set[UUID] | None = None,
) -> None:
    """Batch update (profile_id, group_id, full_name) on profiles using a single unnest query.

    When accessible_group_ids is provided, keep p.group_id IS NULL OR p.group_id = ANY(%s)
    so unassigned listeners and in-scope students can be moved without overwriting concurrent
    moves into out-of-scope groups.
    """
    if not rows:
        return
    profile_ids = [r[0] for r in rows]
    group_ids = [r[1] for r in rows]
    names = [r[2] for r in rows]
    if accessible_group_ids is not None:
        query = (
            "UPDATE public.profiles AS p "
            "SET group_id = v.group_id, "
            "full_name = CASE "
            "  WHEN p.full_name = '' AND v.full_name <> '' THEN v.full_name "
            "  ELSE p.full_name END "
            "FROM unnest(%s::uuid[], %s::uuid[], %s::text[]) AS v(id, group_id, full_name) "
            "WHERE p.id = v.id AND p.role = 'student' "
            "  AND (p.group_id IS NULL OR p.group_id = ANY(%s))"
        )
        params: tuple[Any, ...] = (profile_ids, group_ids, names, list(accessible_group_ids))
    else:
        query = (
            "UPDATE public.profiles AS p "
            "SET group_id = v.group_id, "
            "full_name = CASE "
            "  WHEN p.full_name = '' AND v.full_name <> '' THEN v.full_name "
            "  ELSE p.full_name END "
            "FROM unnest(%s::uuid[], %s::uuid[], %s::text[]) AS v(id, group_id, full_name) "
            "WHERE p.id = v.id AND p.role = 'student'"
        )
        params = (profile_ids, group_ids, names)
    async with conn.cursor() as cur:
        await cur.execute(query, params)


async def get_preassigned_student_by_email(
    conn: AsyncConnection[dict[str, Any]],
    email: str,
    *,
    for_update: bool = False,
) -> dict[str, Any] | None:
    """Fetch existing preassigned_students row matching normalized email."""
    query = (
        "SELECT email, full_name, group_id "
        "FROM public.preassigned_students "
        "WHERE lower(trim(email)) = %s "
        "FOR UPDATE"
        if for_update
        else "SELECT email, full_name, group_id "
        "FROM public.preassigned_students "
        "WHERE lower(trim(email)) = %s"
    )
    async with conn.cursor() as cur:
        await cur.execute(query, (email,))
        return await cur.fetchone()


async def get_preassigned_by_emails(
    conn: AsyncConnection[dict[str, Any]],
    emails: list[str],
) -> dict[str, dict[str, Any]]:
    """Batch-fetch preassigned_students keyed by normalized email."""
    if not emails:
        return {}
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT lower(trim(email)) AS norm_email, email, full_name, group_id "
            "FROM public.preassigned_students "
            "WHERE lower(trim(email)) = ANY(%s)",
            (emails,),
        )
        rows = await cur.fetchall()
    return {str(row["norm_email"]): row for row in rows}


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


async def bulk_upsert_preassigned_students(
    conn: AsyncConnection[dict[str, Any]],
    rows: list[tuple[str, str, UUID]],
    *,
    accessible_group_ids: set[UUID] | None = None,
) -> None:
    """Batch upsert (email, full_name, group_id) rows using a single unnest query.

    When accessible_group_ids is provided, restrict DO UPDATE so a concurrent move to an
    out-of-scope group cannot be overwritten and desynced from public.profiles.
    """
    if not rows:
        return
    emails = [r[0] for r in rows]
    names = [r[1] for r in rows]
    group_ids = [r[2] for r in rows]
    if accessible_group_ids is not None:
        query = (
            "INSERT INTO public.preassigned_students (email, full_name, group_id) "
            "SELECT u.email, u.full_name, u.group_id "
            "FROM unnest(%s::text[], %s::text[], %s::uuid[]) AS u(email, full_name, group_id) "
            "ON CONFLICT (email) DO UPDATE SET "
            "group_id = EXCLUDED.group_id, "
            "full_name = CASE "
            "  WHEN EXCLUDED.full_name <> '' THEN EXCLUDED.full_name "
            "  ELSE public.preassigned_students.full_name END, "
            "imported_at = now() "
            "WHERE public.preassigned_students.group_id IS NULL "
            "  OR public.preassigned_students.group_id = ANY(%s)"
        )
        params: tuple[Any, ...] = (emails, names, group_ids, list(accessible_group_ids))
    else:
        query = (
            "INSERT INTO public.preassigned_students (email, full_name, group_id) "
            "SELECT u.email, u.full_name, u.group_id "
            "FROM unnest(%s::text[], %s::text[], %s::uuid[]) AS u(email, full_name, group_id) "
            "ON CONFLICT (email) DO UPDATE SET "
            "group_id = EXCLUDED.group_id, "
            "full_name = CASE "
            "  WHEN EXCLUDED.full_name <> '' THEN EXCLUDED.full_name "
            "  ELSE public.preassigned_students.full_name END, "
            "imported_at = now()"
        )
        params = (emails, names, group_ids)
    async with conn.cursor() as cur:
        await cur.execute(query, params)


async def detach_profile_from_group(
    conn: AsyncConnection[dict[str, Any]],
    profile_id: UUID,
    group_id: UUID,
) -> bool:
    """Set student profile.group_id = NULL when still in group_id (moves to Listener)."""
    async with conn.cursor() as cur:
        await cur.execute(
            "UPDATE public.profiles SET group_id = NULL "
            "WHERE id = %s AND role = 'student' AND group_id = %s "
            "RETURNING id",
            (profile_id, group_id),
        )
        row = await cur.fetchone()
    return row is not None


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


async def bulk_detach_group_students(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
    emails: list[str],
) -> set[str]:
    """Batch detach registered students (to NULL) and delete preassigned rows in group."""
    if not emails:
        return set()
    affected: set[str] = set()
    async with conn.cursor() as cur:
        await cur.execute(
            "UPDATE public.profiles SET group_id = NULL "
            "WHERE group_id = %s AND role = 'student' AND lower(trim(email)) = ANY(%s) "
            "RETURNING lower(trim(email)) AS norm_email",
            (group_id, emails),
        )
        for row in await cur.fetchall():
            affected.add(str(row["norm_email"]))

    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.preassigned_students "
            "WHERE group_id = %s AND lower(trim(email)) = ANY(%s) "
            "RETURNING lower(trim(email)) AS norm_email",
            (group_id, emails),
        )
        for row in await cur.fetchall():
            affected.add(str(row["norm_email"]))

    return affected
