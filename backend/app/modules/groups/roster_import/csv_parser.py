"""Pure UTF-8 (BOM-safe) parser for KSE Moodle Participants CSV exports."""

import csv
import io

from app.infra.errors import bad_request
from app.modules.groups.roster_import.types import (
    MAX_CSV_BYTES,
    MAX_CSV_ROWS,
    ParsedStudentRow,
    clean_text,
)


def _find_header(headers_map: dict[str, str], candidates: tuple[str, ...]) -> str | None:
    for key in candidates:
        if key in headers_map:
            return headers_map[key]
    return None


def parse_moodle_csv(
    raw_bytes: bytes,
    *,
    require_groups_column: bool = False,
) -> list[ParsedStudentRow]:
    """Parse raw UTF-8 (BOM-safe) KSE Moodle CSV bytes into ParsedStudentRow items."""
    if not raw_bytes:
        raise bad_request("CSV-файл порожній.")
    if len(raw_bytes) > MAX_CSV_BYTES:
        raise bad_request("Файл завеликий (максимум 1 МБ).")
    if b"\x00" in raw_bytes or raw_bytes.startswith(b"PK\x03\x04"):
        raise bad_request("Непідтримуваний бінарний формат. Завантажте CSV-файл (UTF-8).")

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise bad_request(
            "Не вдалося прочитати файл як UTF-8. Експортуйте CSV у кодуванні UTF-8."
        ) from exc

    reader = csv.DictReader(io.StringIO(text, newline=""))
    if not reader.fieldnames:
        raise bad_request("У CSV-файлі відсутній рядок заголовків.")

    headers_map = {
        clean_text(name, max_len=100).lower(): name for name in reader.fieldnames if name
    }
    email_col = _find_header(headers_map, ("email address", "email"))
    first_col = _find_header(headers_map, ("first name", "firstname"))
    last_col = _find_header(headers_map, ("last name", "lastname"))
    full_col = _find_header(headers_map, ("full name", "name"))
    groups_col = _find_header(headers_map, ("groups", "group"))

    if email_col is None:
        raise bad_request("У CSV відсутня обовʼязкова колонка «Email address».")
    if require_groups_column and groups_col is None:
        raise bad_request("Для імпорту на потік у CSV має бути колонка «Groups».")

    rows: list[ParsedStudentRow] = []
    for row_number, raw_row in enumerate(reader, start=2):
        if not any((v or "").strip() for v in raw_row.values() if isinstance(v, str)):
            continue
        if len(rows) >= MAX_CSV_ROWS:
            raise bad_request(
                f"У файлі забагато рядків (максимум {MAX_CSV_ROWS} студентів за один імпорт)."
            )

        email = clean_text(raw_row.get(email_col), max_len=254).lower()
        first = clean_text(raw_row.get(first_col), max_len=100) if first_col else ""
        last = clean_text(raw_row.get(last_col), max_len=100) if last_col else ""
        combined = f"{first} {last}".strip()
        if not combined and full_col:
            combined = clean_text(raw_row.get(full_col), max_len=200)
        full_name = combined[:200]

        raw_group = clean_text(raw_row.get(groups_col), max_len=250) if groups_col else ""
        group_names_list: list[str] = []
        seen_groups: set[str] = set()
        for part in raw_group.split(","):
            cleaned_part = clean_text(part, max_len=100)
            key = cleaned_part.lower()
            if cleaned_part and key not in seen_groups:
                seen_groups.add(key)
                group_names_list.append(cleaned_part)

        rows.append(
            ParsedStudentRow(
                row_number=row_number,
                email=email,
                full_name=full_name,
                raw_group=raw_group,
                group_names=tuple(group_names_list),
            )
        )

    if not rows:
        raise bad_request("У CSV-файлі немає жодного рядка зі студентами.")
    return rows
