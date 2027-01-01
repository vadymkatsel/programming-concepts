"""Shared constants, normalized row type, and text helper for roster importers."""

import re
from dataclasses import dataclass

MAX_CSV_BYTES = 1_048_576  # 1 MB
MAX_CSV_ROWS = 500
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")

MAPPING_CREATE = "__create__"
MAPPING_SKIP = "__skip__"


@dataclass(frozen=True, slots=True)
class ParsedStudentRow:
    """Format-agnostic student row produced by any roster parser (CSV, Moodle API, etc.)."""

    row_number: int
    email: str
    full_name: str
    raw_group: str
    group_names: tuple[str, ...]


def clean_text(value: str | None, *, max_len: int = 200) -> str:
    """Strip control characters and outer whitespace, capping at max_len."""
    if not value:
        return ""
    cleaned = _CONTROL_CHARS_RE.sub(" ", value).strip()
    return cleaned[:max_len]
