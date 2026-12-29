"""HTTP routes for sparse course module visibility & order overrides (/api/v1/courses)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response, status

from app.infra.auth import CurrentUser
from app.infra.db import DbConnDep
from app.infra.permissions import Permission, ensure_can_manage_course, require_permission
from app.modules.courses import repository
from app.modules.courses.schemas import (
    CONTENT_SLUG_PATTERN,
    CourseModuleListResponse,
    CourseModuleReorderRequest,
)

router = APIRouter(prefix="/courses", tags=["courses"])

CoursesManagerDep = Annotated[CurrentUser, Depends(require_permission(Permission.COURSES_MANAGE))]
ContentSlugPath = Annotated[str, Path(pattern=CONTENT_SLUG_PATTERN)]


@router.get("/{slug}/modules", response_model=CourseModuleListResponse)
async def get_course_modules(
    slug: ContentSlugPath,
    response: Response,
    conn: DbConnDep,
    fresh: Annotated[bool, Query()] = False,
) -> CourseModuleListResponse:
    """Return sparse module visibility and order overrides (public for guests & students)."""
    response.headers["Cache-Control"] = (
        "no-store" if fresh else "public, s-maxage=120, stale-while-revalidate=300"
    )
    overrides = await repository.list_module_overrides(conn, slug)
    return CourseModuleListResponse(content_slug=slug, overrides=overrides)


@router.patch("/{slug}/modules/reorder", response_model=CourseModuleListResponse)
async def reorder_course_modules(
    slug: ContentSlugPath,
    body: CourseModuleReorderRequest,
    response: Response,
    user: CoursesManagerDep,
    conn: DbConnDep,
) -> CourseModuleListResponse:
    """Upsert module visibility and order overrides for an authorized course."""
    await ensure_can_manage_course(conn, user, slug)
    response.headers["Cache-Control"] = "no-store"
    overrides = await repository.upsert_module_overrides(conn, slug, body.items)
    return CourseModuleListResponse(content_slug=slug, overrides=overrides)


@router.delete("/{slug}/modules/overrides", status_code=status.HTTP_204_NO_CONTENT)
async def reset_course_module_overrides(
    slug: ContentSlugPath,
    user: CoursesManagerDep,
    conn: DbConnDep,
) -> Response:
    """Delete all module overrides for an authorized course, restoring Git defaults."""
    await ensure_can_manage_course(conn, user, slug)
    await repository.delete_module_overrides(conn, slug)
    return Response(
        status_code=status.HTTP_204_NO_CONTENT,
        headers={"Cache-Control": "no-store"},
    )
