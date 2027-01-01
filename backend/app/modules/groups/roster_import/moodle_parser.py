"""Pure adapter converting Moodle `core_enrol_get_enrolled_users` output to ParsedStudentRow."""

from typing import Any

from app.infra.errors import bad_request
from app.modules.groups.roster_import.types import (
    MAX_CSV_ROWS,
    ParsedStudentRow,
    clean_text,
)

_MOODLE_STAFF_ROLES = frozenset({"editingteacher", "teacher", "manager", "coursecreator"})


def parse_moodle_enrolled_users(
    enrolled_users: list[dict[str, Any]],
) -> list[ParsedStudentRow]:
    """Adapt Moodle `core_enrol_get_enrolled_users` output into ParsedStudentRow items."""
    any_has_roles = any(
        isinstance(u, dict) and isinstance(u.get("roles"), list) and bool(u["roles"])
        for u in enrolled_users
    )
    rows: list[ParsedStudentRow] = []

    for raw_user in enrolled_users:
        if not isinstance(raw_user, dict):
            continue
        if raw_user.get("suspended") in (True, 1, "1"):
            continue

        raw_roles = raw_user.get("roles")
        roles_list = raw_roles if isinstance(raw_roles, list) else []
        role_shortnames = {
            str(r.get("shortname") or "").strip().lower()
            for r in roles_list
            if isinstance(r, dict)
        }
        if role_shortnames & _MOODLE_STAFF_ROLES:
            continue
        if any_has_roles and "student" not in role_shortnames:
            continue

        if len(rows) >= MAX_CSV_ROWS:
            raise bad_request(
                f"У курсі забагато студентів (максимум {MAX_CSV_ROWS} за один імпорт)."
            )

        email = clean_text(str(raw_user.get("email") or ""), max_len=254).lower()
        first = clean_text(str(raw_user.get("firstname") or ""), max_len=100)
        last = clean_text(str(raw_user.get("lastname") or ""), max_len=100)
        combined = f"{first} {last}".strip()
        if not combined:
            combined = clean_text(str(raw_user.get("fullname") or ""), max_len=200)
        full_name = combined[:200]

        group_names_list: list[str] = []
        seen_groups: set[str] = set()
        raw_groups = raw_user.get("groups")
        groups_list = raw_groups if isinstance(raw_groups, list) else []
        for grp in groups_list:
            if not isinstance(grp, dict):
                continue
            cleaned_name = clean_text(str(grp.get("name") or ""), max_len=100)
            key = cleaned_name.lower()
            if cleaned_name and key not in seen_groups:
                seen_groups.add(key)
                group_names_list.append(cleaned_name)

        raw_group = ", ".join(group_names_list)[:250]
        rows.append(
            ParsedStudentRow(
                row_number=len(rows) + 1,
                email=email,
                full_name=full_name,
                raw_group=raw_group,
                group_names=tuple(group_names_list),
            )
        )

    if not rows:
        raise bad_request("У курсі Moodle не знайдено жодного активного студента.")
    return rows
