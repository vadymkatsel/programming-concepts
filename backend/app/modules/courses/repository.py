"""Parameterized SQL repository for public.course_modules overrides."""

from app.infra.db import DbConn
from app.modules.courses.schemas import (
    CourseModuleOverrideInput,
    CourseModuleOverrideResponse,
)


async def list_module_overrides(
    conn: DbConn,
    content_slug: str,
) -> list[CourseModuleOverrideResponse]:
    """Return persisted overrides ordered by order_index ASC, slug ASC."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT slug, order_index, is_visible, updated_at "
            "FROM public.course_modules "
            "WHERE content_slug = %s "
            "ORDER BY order_index ASC, slug ASC",
            (content_slug,),
        )
        rows = await cur.fetchall()
    return [CourseModuleOverrideResponse(**row) for row in rows]


async def upsert_module_overrides(
    conn: DbConn,
    content_slug: str,
    items: list[CourseModuleOverrideInput],
) -> list[CourseModuleOverrideResponse]:
    """Atomically upsert module order and visibility overrides for a course."""
    sorted_items = sorted(items, key=lambda item: item.slug)
    params = [
        (
            content_slug,
            item.slug,
            item.slug,
            f"{content_slug}/{item.slug}.md",
            item.order_index,
            item.is_visible,
        )
        for item in sorted_items
    ]
    async with conn.transaction():
        async with conn.cursor() as cur:
            await cur.executemany(
                "INSERT INTO public.course_modules ("
                "    content_slug, slug, section_title, title, file_path, order_index, is_visible"
                ") VALUES (%s, %s, '', %s, %s, %s, %s) "
                "ON CONFLICT (content_slug, slug) DO UPDATE "
                "SET order_index = EXCLUDED.order_index, "
                "    is_visible = EXCLUDED.is_visible, "
                "    updated_at = now()",
                params,
            )
        return await list_module_overrides(conn, content_slug)


async def delete_module_overrides(
    conn: DbConn,
    content_slug: str,
) -> int:
    """Atomically remove all module overrides for a course, returning deleted row count."""
    async with conn.transaction():
        async with conn.cursor() as cur:
            await cur.execute(
                "DELETE FROM public.course_modules WHERE content_slug = %s",
                (content_slug,),
            )
            return cur.rowcount or 0
