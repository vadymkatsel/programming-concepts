#!/usr/bin/env python3
"""
Migrate Quarto courses (.qmd) and media assets from `programming-concepts-course`
into `programiing-concepts-reacted/content/courses/` and `frontend/public/courses/`,
and generate `frontend/src/features/courses/manifest.ts` from `_quarto.yml`.
"""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
OLD_REPO = REPO_ROOT.parent / "programming-concepts-course"
CONTENT_OUT = REPO_ROOT / "content" / "courses"
PUBLIC_OUT = REPO_ROOT / "frontend" / "public" / "courses"
MANIFEST_OUT = REPO_ROOT / "frontend" / "src" / "shared" / "courses" / "manifest.ts"

COURSE_MAP = {
    "be": {
        "old_dir": "be-course",
        "sidebar_id": "be-sidebar",
        "code": "BE",
        "title": "Бізнес Економіка",
        "description": "Прикладний аналіз бізнес-даних та робота з ключовими показниками",
        "pathLabel": "/courses/be-course/",
        "status": "active",
        "statusLabel": "Активний",
    },
    "ebd": {
        "old_dir": "ebd-course",
        "sidebar_id": "ebd-sidebar",
        "code": "EBD",
        "title": "Економіка та Великі дані",
        "description": "Робота з великими даними та сучасне економічне моделювання",
        "pathLabel": "/courses/ebd-course/",
        "status": "done",
        "statusLabel": "Завершений",
    },
    "math": {
        "old_dir": "math-course",
        "sidebar_id": "math-sidebar",
        "code": "MATH",
        "title": "Математика",
        "description": "Математичні алгоритми, логіка та основи програмування",
        "pathLabel": "/courses/math-course/",
        "status": "done",
        "statusLabel": "Завершений",
    },
}


def extract_title_from_qmd(qmd_path: Path, fallback_slug: str) -> str:
    """Extract `title:` from YAML frontmatter, falling back to first `# Heading` or slug."""
    if not qmd_path.exists():
        return fallback_slug

    text = qmd_path.read_text(encoding="utf-8", errors="replace")

    # 1. Check YAML frontmatter
    fm_match = re.match(r"^\ufeff?---\r?\n(.*?)\r?\n---", text, re.DOTALL)
    if fm_match:
        fm = fm_match.group(1)
        title_match = re.search(r"^\s*title\s*:\s*(.+?)\s*$", fm, re.MULTILINE)
        if title_match:
            raw = title_match.group(1).strip()
            if (raw.startswith('"') and raw.endswith('"')) or (
                raw.startswith("'") and raw.endswith("'")
            ):
                raw = raw[1:-1]
            if raw:
                return raw

    # 2. Fallback to first H1 heading
    h1_match = re.search(r"^#\s+(.+?)\s*$", text, re.MULTILINE)
    if h1_match:
        return h1_match.group(1).strip()

    # 3. Fallback to slug
    return fallback_slug.split("/")[-1].replace("-", " ").title()


def parse_quarto_sidebars(quarto_yml: Path) -> dict[str, list[Any]]:
    """
    Parse the `website.sidebar` section of `_quarto.yml` without requiring PyYAML.
    Returns a dict mapping sidebar id -> nested list of paths / section dicts.
    """
    try:
        import yaml  # type: ignore

        data = yaml.safe_load(quarto_yml.read_text(encoding="utf-8"))
        sidebars: dict[str, list[Any]] = {}
        for sb in data.get("website", {}).get("sidebar", []):
            if isinstance(sb, dict) and "id" in sb:
                sidebars[sb["id"]] = sb.get("contents", [])
        return sidebars
    except ImportError:
        pass

    # Fallback lightweight indentation parser specifically for `_quarto.yml` sidebars
    lines = quarto_yml.read_text(encoding="utf-8").splitlines()
    sidebars = {}
    in_sidebar = False
    sidebar_indent = -1
    current_id: str | None = None
    # Stack of (indent, list_ref)
    stack: list[tuple[int, list[Any]]] = []

    for raw_line in lines:
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(raw_line) - len(raw_line.lstrip(" "))

        if stripped == "sidebar:":
            in_sidebar = True
            sidebar_indent = indent
            continue

        if in_sidebar and indent <= sidebar_indent:
            break

        if not in_sidebar:
            continue

        m_id = re.match(r"^-\s+id:\s*(\S+)", stripped)
        if m_id:
            current_id = m_id.group(1)
            sidebars[current_id] = []
            stack = []
            continue

        if current_id is None:
            continue

        if stripped == "contents:":
            if not stack:
                stack.append((indent, sidebars[current_id]))
            continue

        if stripped.startswith("active-modes:") or stripped.startswith("title:") or stripped.startswith("search:") or stripped.startswith("collapse-level:"):
            continue

        # Pop stack to matching parent
        while stack and indent <= stack[-1][0]:
            stack.pop()

        if not stack:
            continue

        m_sec = re.match(r'^-\s+section:\s*["\']?(.+?)["\']?\s*$', stripped)
        if m_sec:
            sec_obj: dict[str, Any] = {"section": m_sec.group(1), "contents": []}
            stack[-1][1].append(sec_obj)
            # Push the section's contents list expecting deeper indent
            stack.append((indent + 1, sec_obj["contents"]))
            continue

        m_item = re.match(r"^-\s+(.+?)\s*$", stripped)
        if m_item:
            stack[-1][1].append(m_item.group(1).strip())

    return sidebars


def build_sections(
    course_slug: str,
    old_dir: str,
    raw_contents: list[Any],
) -> list[dict[str, Any]]:
    prefix = f"courses/{old_dir}/modules/"
    sections: list[dict[str, Any]] = []
    top_level_items: list[dict[str, str]] = []

    def make_item(entry: str) -> dict[str, str]:
        rel = entry[len(prefix) :] if entry.startswith(prefix) else entry
        rel_no_ext = re.sub(r"\.qmd$", "", rel)
        qmd_path = OLD_REPO / "courses" / old_dir / "modules" / rel
        title = extract_title_from_qmd(qmd_path, rel_no_ext)
        return {
            "slug": rel_no_ext,
            "title": title,
            "filePath": f"{course_slug}/{rel_no_ext}.md",
        }

    def convert_section(sec_dict: dict[str, Any]) -> dict[str, Any]:
        items: list[dict[str, str]] = []
        subsections: list[dict[str, Any]] = []
        for child in sec_dict.get("contents", []):
            if isinstance(child, str):
                items.append(make_item(child))
            elif isinstance(child, dict) and "section" in child:
                subsections.append(convert_section(child))
        result: dict[str, Any] = {
            "title": sec_dict["section"],
            "items": items,
        }
        if subsections:
            result["subsections"] = subsections
        return result

    for entry in raw_contents:
        if isinstance(entry, str):
            top_level_items.append(make_item(entry))
        elif isinstance(entry, dict) and "section" in entry:
            sections.append(convert_section(entry))

    if top_level_items:
        sections.insert(0, {"title": "Огляд", "items": top_level_items})

    return sections


def copy_courses_and_media() -> dict[str, dict[str, int]]:
    stats: dict[str, dict[str, int]] = {}

    for slug, cfg in COURSE_MAP.items():
        old_course_dir = OLD_REPO / "courses" / cfg["old_dir"]
        modules_src = old_course_dir / "modules"
        modules_dst = CONTENT_OUT / slug
        media_dst = PUBLIC_OUT / slug / "sources"

        md_count = 0
        media_count = 0

        # 1. Copy .qmd -> .md
        for qmd_file in sorted(modules_src.rglob("*.qmd")):
            rel = qmd_file.relative_to(modules_src)
            dst_file = modules_dst / rel.with_suffix(".md")
            dst_file.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(qmd_file, dst_file)
            md_count += 1

        # 2. Copy courses/{old_dir}/sources/** -> frontend/public/courses/{slug}/sources/**
        sources_src = old_course_dir / "sources"
        if sources_src.exists():
            for asset in sorted(sources_src.rglob("*")):
                if asset.is_file():
                    rel = asset.relative_to(sources_src)
                    dst_file = media_dst / rel
                    dst_file.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(asset, dst_file)
                    media_count += 1

        # 3. Copy any images/files inside modules/**/sources/** -> frontend/public/courses/{slug}/sources/**
        for nested_sources in modules_src.rglob("sources"):
            if nested_sources.is_dir():
                for asset in sorted(nested_sources.rglob("*")):
                    if asset.is_file():
                        rel = asset.relative_to(nested_sources)
                        dst_file = media_dst / rel
                        dst_file.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(asset, dst_file)
                        media_count += 1

        stats[slug] = {"modules": md_count, "media": media_count}

    return stats


def generate_manifest(sidebars: dict[str, list[Any]]) -> None:
    manifest_data: list[dict[str, Any]] = []
    for slug in ("be", "ebd", "math"):
        cfg = COURSE_MAP[slug]
        raw_contents = sidebars.get(cfg["sidebar_id"], [])
        sections = build_sections(slug, cfg["old_dir"], raw_contents)
        manifest_data.append(
            {
                "slug": slug,
                "code": cfg["code"],
                "title": cfg["title"],
                "description": cfg["description"],
                "pathLabel": cfg["pathLabel"],
                "status": cfg["status"],
                "statusLabel": cfg["statusLabel"],
                "sections": sections,
            }
        )

    manifest_json = json.dumps(manifest_data, ensure_ascii=False, indent=2)

    ts_content = f"""// Auto-generated by scripts/migrate_courses.py from programming-concepts-course/_quarto.yml
// Do not hand-edit module paths without updating content/courses/.

export interface CourseModuleItem {{
  slug: string;
  title: string;
  filePath: string;
}}

export interface CourseSection {{
  title: string;
  items: CourseModuleItem[];
  subsections?: CourseSection[];
}}

export interface CourseMeta {{
  slug: 'be' | 'ebd' | 'math';
  code: string;
  title: string;
  description: string;
  pathLabel: string;
  status: 'active' | 'done';
  statusLabel: string;
  sections: CourseSection[];
}}

const moduleFiles = import.meta.glob<string>('../../../../content/courses/**/*.md', {{
  query: '?raw',
  import: 'default',
}});

export const coursesManifest: CourseMeta[] = {manifest_json};

export function getCourseBySlug(slug: string): CourseMeta | undefined {{
  return coursesManifest.find((course) => course.slug === slug);
}}

export function flattenCourseModules(course: CourseMeta): CourseModuleItem[] {{
  const result: CourseModuleItem[] = [];
  const walk = (sections: CourseSection[]) => {{
    for (const section of sections) {{
      result.push(...section.items);
      if (section.subsections) {{
        walk(section.subsections);
      }}
    }}
  }};
  walk(course.sections);
  return result;
}}

export function getModuleLoader(
  courseSlug: string,
  moduleSlug: string,
): (() => Promise<string>) | undefined {{
  const cleanModule = moduleSlug.replace(/^\\/+|\\/+$/g, '').replace(/\\.(md|qmd)$/i, '') || 'index';
  const targetKey = `../../../../content/courses/${{courseSlug}}/${{cleanModule}}.md`;
  return moduleFiles[targetKey];
}}
"""

    MANIFEST_OUT.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_OUT.write_text(ts_content, encoding="utf-8")


def main() -> None:
    quarto_yml = OLD_REPO / "_quarto.yml"
    if not quarto_yml.exists():
        raise FileNotFoundError(f"Could not find {quarto_yml}")

    stats = copy_courses_and_media()
    sidebars = parse_quarto_sidebars(quarto_yml)
    generate_manifest(sidebars)

    print("Migration complete!")
    total_md = 0
    total_media = 0
    for slug, s in stats.items():
        total_md += s["modules"]
        total_media += s["media"]
        print(f"  {slug}: {s['modules']} modules, {s['media']} media files")
    print(f"Total: {total_md} modules, {total_media} media files")
    print(f"Generated manifest: {MANIFEST_OUT}")


if __name__ == "__main__":
    main()
