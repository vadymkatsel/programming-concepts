import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = fs.realpathSync(path.resolve(scriptDir, '..', '..'));
const coursesYamlPath = path.join(repoRoot, 'content', 'courses.yaml');
const coursesContentDir = path.join(repoRoot, 'content', 'courses');
const outputPath = path.join(
  repoRoot,
  'frontend',
  'src',
  'shared',
  'courses',
  'manifest.generated.ts',
);

const VALID_THEMES = new Set(['amber', 'emerald', 'indigo', 'default']);
const VALID_STATUSES = new Set(['active', 'done', 'wip']);

/**
 * Normalize a relative file path to a POSIX slug without `.md` extension.
 */
function toPosixSlug(relPath) {
  return relPath.replace(/\\/g, '/').replace(/\.md$/i, '');
}

/**
 * Humanize a module slug basename as a fallback title when frontmatter has no title.
 */
function humanizeSlug(slug) {
  const base = slug.split('/').pop() ?? slug;
  const spaced = base.replace(/[-_]+/g, ' ').trim();
  if (!spaced) return slug;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Recursively collect all `.md` files under a directory, ignoring dotfiles/dotdirs.
 * Returns a Map of posixSlug -> absoluteFilePath.
 */
function discoverMarkdownFiles(rootDir) {
  const found = new Map();

  function walk(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        const rel = path.relative(rootDir, fullPath);
        const slug = toPosixSlug(rel);
        found.set(slug, fullPath);
      }
    }
  }

  walk(rootDir);
  return found;
}

/**
 * Extract minimal YAML frontmatter (`title` and optional `subtitle`) from a `.md` file.
 */
function readFrontmatter(filePath, fallbackSlug) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    return { title: humanizeSlug(fallbackSlug), subtitle: undefined };
  }

  let parsed;
  try {
    parsed = yaml.load(match[1]);
  } catch (err) {
    throw new Error(
      `Invalid YAML frontmatter in ${path.relative(repoRoot, filePath)}: ${err.message}`,
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    return { title: humanizeSlug(fallbackSlug), subtitle: undefined };
  }

  const rawTitle = typeof parsed.title === 'string' ? parsed.title.trim() : '';
  const rawSubtitle = typeof parsed.subtitle === 'string' ? parsed.subtitle.trim() : '';

  return {
    title: rawTitle || humanizeSlug(fallbackSlug),
    subtitle: rawSubtitle || undefined,
  };
}

/**
 * Validate and normalize a raw course section (and any nested subsections).
 */
function processSections(rawSections, context) {
  if (!Array.isArray(rawSections)) return [];

  return rawSections.map((rawSection, idx) => {
    if (!rawSection || typeof rawSection !== 'object') {
      throw new Error(
        `Course "${context.courseSlug}" section #${idx + 1} must be an object.`,
      );
    }

    const title = typeof rawSection.title === 'string' ? rawSection.title : '';
    const rawItems = Array.isArray(rawSection.items) ? rawSection.items : [];

    const items = rawItems.map((rawItem, itemIdx) => {
      let slug;
      let overrideTitle;
      let visible = true;

      if (typeof rawItem === 'string') {
        slug = rawItem.trim();
      } else if (rawItem && typeof rawItem === 'object') {
        if (typeof rawItem.slug !== 'string' || !rawItem.slug.trim()) {
          throw new Error(
            `Course "${context.courseSlug}" section "${title}" item #${itemIdx + 1} is missing a valid "slug".`,
          );
        }
        slug = rawItem.slug.trim();
        if (rawItem.title !== undefined) {
          if (typeof rawItem.title !== 'string') {
            throw new Error(
              `Course "${context.courseSlug}" module "${slug}" has a non-string "title" override.`,
            );
          }
          overrideTitle = rawItem.title.trim() || undefined;
        }
        if (rawItem.visible !== undefined) {
          if (typeof rawItem.visible !== 'boolean') {
            throw new Error(
              `Course "${context.courseSlug}" module "${slug}" has a non-boolean "visible" flag.`,
            );
          }
          visible = rawItem.visible;
        }
      } else {
        throw new Error(
          `Course "${context.courseSlug}" section "${title}" item #${itemIdx + 1} must be a string slug or object.`,
        );
      }

      const normalizedSlug = toPosixSlug(slug.replace(/^\/+|\/+$/g, ''));

      if (context.seenSlugs.has(normalizedSlug)) {
        throw new Error(
          `Duplicate module slug "${normalizedSlug}" in course "${context.courseSlug}".`,
        );
      }

      const filePath = context.discovered.get(normalizedSlug);
      if (!filePath) {
        throw new Error(
          `Missing markdown file for course "${context.courseSlug}" module "${normalizedSlug}" (expected content/courses/${context.courseSlug}/${normalizedSlug}.md).`,
        );
      }

      context.seenSlugs.add(normalizedSlug);

      const fm = readFrontmatter(filePath, normalizedSlug);
      const entry = {
        slug: normalizedSlug,
        title: overrideTitle ?? fm.title,
        ...(fm.subtitle ? { subtitle: fm.subtitle } : {}),
        filePath: `${context.courseSlug}/${normalizedSlug}.md`,
        visible,
      };

      if (visible) {
        context.visibleCount += 1;
      }

      return entry;
    });

    const section = { title, items };

    if (Array.isArray(rawSection.subsections) && rawSection.subsections.length > 0) {
      section.subsections = processSections(rawSection.subsections, context);
    }

    return section;
  });
}

function main() {
  if (!fs.existsSync(coursesYamlPath)) {
    throw new Error(`Missing courses registry at ${coursesYamlPath}`);
  }

  const rawYaml = fs.readFileSync(coursesYamlPath, 'utf8').replace(/^\uFEFF/, '');
  const config = yaml.load(rawYaml);

  if (!config || typeof config !== 'object' || !Array.isArray(config.courses)) {
    throw new Error('content/courses.yaml must contain a top-level "courses" array.');
  }

  const seenCourseSlugs = new Set();
  const manifest = [];
  let totalVisible = 0;
  let totalDrafts = 0;

  for (const rawCourse of config.courses) {
    if (!rawCourse || typeof rawCourse !== 'object') {
      throw new Error('Each entry in content/courses.yaml "courses" must be an object.');
    }

    const slug = typeof rawCourse.slug === 'string' ? rawCourse.slug.trim() : '';
    const title = typeof rawCourse.title === 'string' ? rawCourse.title.trim() : '';

    if (!slug) {
      throw new Error('Every course in content/courses.yaml must define a non-empty "slug".');
    }
    if (!title) {
      throw new Error(`Course "${slug}" in content/courses.yaml must define a non-empty "title".`);
    }
    if (seenCourseSlugs.has(slug)) {
      throw new Error(`Duplicate course slug "${slug}" in content/courses.yaml.`);
    }
    seenCourseSlugs.add(slug);

    const status = rawCourse.status ?? 'active';
    if (!VALID_STATUSES.has(status)) {
      throw new Error(
        `Course "${slug}" has invalid status "${status}" (expected "active" or "done").`,
      );
    }

    const theme = rawCourse.theme ?? 'default';
    if (!VALID_THEMES.has(theme)) {
      throw new Error(
        `Course "${slug}" has invalid theme "${theme}" (expected amber | emerald | indigo | default).`,
      );
    }

    const courseDir = path.join(coursesContentDir, slug);
    if (!fs.existsSync(courseDir) || !fs.statSync(courseDir).isDirectory()) {
      throw new Error(
        `Course directory not found for "${slug}": expected content/courses/${slug}/`,
      );
    }

    const discovered = discoverMarkdownFiles(courseDir);
    const context = {
      courseSlug: slug,
      discovered,
      seenSlugs: new Set(),
      visibleCount: 0,
    };

    const sections = processSections(rawCourse.sections ?? [], context);

    const draftSlugs = Array.from(discovered.keys())
      .filter((discoveredSlug) => !context.seenSlugs.has(discoveredSlug))
      .sort((a, b) => a.localeCompare(b, 'en'));

    const drafts = draftSlugs.map((draftSlug) => {
      const fm = readFrontmatter(discovered.get(draftSlug), draftSlug);
      return {
        slug: draftSlug,
        title: fm.title,
        ...(fm.subtitle ? { subtitle: fm.subtitle } : {}),
        filePath: `${slug}/${draftSlug}.md`,
        visible: false,
      };
    });

    totalVisible += context.visibleCount;
    totalDrafts += drafts.length;

    manifest.push({
      slug,
      code:
        typeof rawCourse.code === 'string' && rawCourse.code.trim()
          ? rawCourse.code.trim()
          : slug.toUpperCase(),
      title,
      description:
        typeof rawCourse.description === 'string' ? rawCourse.description.trim() : '',
      pathLabel:
        typeof rawCourse.pathLabel === 'string' && rawCourse.pathLabel.trim()
          ? rawCourse.pathLabel.trim()
          : `/courses/${slug}-course/`,
      status,
      statusLabel:
        typeof rawCourse.statusLabel === 'string' && rawCourse.statusLabel.trim()
          ? rawCourse.statusLabel.trim()
          : status === 'active'
            ? 'Активний'
            : 'Завершений',
      theme,
      sections,
      drafts,
    });
  }

  const output = `// AUTO-GENERATED by scripts/gen-courses-manifest.mjs from content/courses.yaml — DO NOT EDIT
import type { CourseMeta } from './types';

export const coursesManifest: CourseMeta[] = ${JSON.stringify(manifest, null, 2)};
`;

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, output.replace(/\r\n/g, '\n'), 'utf8');

  console.log(
    `[gen-courses-manifest] Generated ${manifest.length} courses, ${totalVisible} visible modules, ${totalDrafts} hidden drafts -> ${path.relative(repoRoot, outputPath).replace(/\\/g, '/')}`,
  );
}

main();
