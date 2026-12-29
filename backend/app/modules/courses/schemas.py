"""Pydantic v2 contracts for course module visibility and order overrides."""

import re
from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator

CONTENT_SLUG_PATTERN = r"^[a-z0-9][a-z0-9_-]{0,49}$"
MODULE_SLUG_PATTERN = r"^[a-zA-Z0-9][a-zA-Z0-9/_-]{0,199}$"

_MODULE_SLUG_RE = re.compile(MODULE_SLUG_PATTERN)


class CourseModuleOverrideResponse(BaseModel):
    """Single persisted module override entry."""

    slug: str
    order_index: int
    is_visible: bool
    updated_at: datetime


class CourseModuleListResponse(BaseModel):
    """Sparse list of module overrides for a course content_slug."""

    content_slug: str
    overrides: list[CourseModuleOverrideResponse]


class CourseModuleOverrideInput(BaseModel):
    """Input entry for upserting a module's order and visibility."""

    slug: str
    order_index: int = Field(ge=0, le=10000)
    is_visible: bool

    @field_validator("slug")
    @classmethod
    def validate_module_slug(cls, value: str) -> str:
        slug = value.strip()
        if not slug or slug.startswith("/") or slug.endswith("/") or "//" in slug:
            raise ValueError("Invalid module slug path.")
        if ".." in slug:
            raise ValueError("Module slug must not contain '..'.")
        if not _MODULE_SLUG_RE.fullmatch(slug):
            raise ValueError("Module slug contains unsupported characters.")
        return slug


class CourseModuleReorderRequest(BaseModel):
    """Batch request to upsert module order and visibility overrides."""

    items: list[CourseModuleOverrideInput] = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def validate_unique_slugs(self) -> "CourseModuleReorderRequest":
        seen: set[str] = set()
        for item in self.items:
            if item.slug in seen:
                raise ValueError(f"Duplicate module slug: {item.slug}")
            seen.add(item.slug)
        return self
