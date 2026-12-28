import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = fs.realpathSync(path.resolve(scriptDir, '..', '..'));
const coursesYamlPath = path.join(repoRoot, 'content', 'courses.yaml');
const coursesContentDir = path.join(repoRoot, 'content', 'courses');
const outputPath = path.join(repoRoot, 'frontend', 'public', 'search-index.json');

const MAX_CHUNK_TEXT_LENGTH = 420;

function toPosixSlug(relPath) {
  return relPath.replace(/\\/g, '/').replace(/\.md$/i, '');
}

function humanizeSlug(slug) {
  const base = slug.split('/').pop() ?? slug;
  const spaced = base.replace(/[-_]+/g, ' ').trim();
  if (!spaced) return slug;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Exact mirror of `stripInlineMarkdown` in `src/shared/markdown/preprocessQuarto.ts`.
 */
function stripInlineMarkdown(text) {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();
}

/**
 * Exact mirror of `slugifyHeading` in `src/shared/markdown/preprocessQuarto.ts`.
 */
function slugifyHeading(text) {
  const cleaned = stripInlineMarkdown(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  return cleaned || 'section';
}

/**
 * Exact mirror of `createSlugger` in `src/shared/markdown/preprocessQuarto.ts`.
 */
function createSlugger() {
  const seen = new Map();
  return (rawText) => {
    const base = slugifyHeading(rawText);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count + 1}`;
  };
}

function parseFrontmatter(raw, fallbackSlug) {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) {
    return {
      title: humanizeSlug(fallbackSlug),
      subtitle: '',
      body: normalized,
    };
  }

  let parsed = null;
  try {
    parsed = yaml.load(match[1]);
  } catch (err) {
    throw new Error(`Invalid YAML frontmatter for "${fallbackSlug}": ${err.message}`);
  }

  const rawTitle = parsed && typeof parsed.title === 'string' ? parsed.title.trim() : '';
  const rawSubtitle = parsed && typeof parsed.subtitle === 'string' ? parsed.subtitle.trim() : '';

  return {
    title: rawTitle || humanizeSlug(fallbackSlug),
    subtitle: rawSubtitle,
    body: normalized.slice(match[0].length),
  };
}

function parseDivAttributes(attrString) {
  const classes = [];
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g;
  let match;
  while ((match = attrRegex.exec(attrString)) !== null) {
    attrs[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  const remaining = attrString.replace(attrRegex, ' ');
  for (const token of remaining.split(/\s+/)) {
    if (token.startsWith('.') && token.length > 1) {
      classes.push(token.slice(1));
    }
  }
  return { classes, attrs };
}

/**
 * Strip Quarto fenced-div wrappers while marking headings inside `panel-tabset`
 * and inferred callout titles so heading anchor IDs match `preprocessQuarto.ts`.
 */
function preprocessDivsForChunking(markdown) {
  const lines = markdown.split('\n');
  const output = [];
  const stack = [];

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  const pushLine = (line) => {
    if (stack.length > 0) {
      stack[stack.length - 1].buffer.push(line);
    } else {
      output.push(line);
    }
  };

  const finalizeFrame = (frame) => {
    const inner = frame.buffer.join('\n').trim();
    if (frame.kind === 'tabset') {
      return `<!--TABSET_OPEN-->\n${inner}\n<!--TABSET_CLOSE-->`;
    }
    if (frame.kind === 'callout' && !frame.hasExplicitTitle) {
      const innerLines = inner.split('\n');
      const firstNonEmptyIdx = innerLines.findIndex((l) => l.trim() !== '');
      if (firstNonEmptyIdx !== -1) {
        const headingMatch = innerLines[firstNonEmptyIdx].match(/^#{1,3}\s+(.+?)\s*$/);
        if (headingMatch) {
          const inferredTitle = stripInlineMarkdown(headingMatch[1]);
          const remaining = innerLines
            .slice(firstNonEmptyIdx + 1)
            .join('\n')
            .trim();
          return `${inferredTitle}\n${remaining}`;
        }
      }
    }
    return inner;
  };

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (!inFence && fenceMatch) {
      inFence = true;
      fenceChar = fenceMatch[1][0];
      fenceLen = fenceMatch[1].length;
      pushLine(line);
      continue;
    }

    if (inFence) {
      const closeFenceMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (
        closeFenceMatch &&
        closeFenceMatch[1][0] === fenceChar &&
        closeFenceMatch[1].length >= fenceLen
      ) {
        inFence = false;
      }
      pushLine(line);
      continue;
    }

    const openMatch = line.match(/^(:{3,})\s*\{([^}]+)\}\s*$/);
    if (openMatch) {
      const { classes, attrs } = parseDivAttributes(openMatch[2]);
      const calloutClass = classes.find((c) => c.startsWith('callout-'));
      if (calloutClass) {
        stack.push({
          kind: 'callout',
          hasExplicitTitle: Boolean(attrs.title),
          buffer: attrs.title ? [attrs.title] : [],
        });
        continue;
      }
      if (classes.includes('panel-tabset')) {
        stack.push({ kind: 'tabset', buffer: [] });
        continue;
      }
      stack.push({ kind: 'generic', buffer: [] });
      continue;
    }

    const closeMatch = line.match(/^(:{3,})\s*$/);
    if (closeMatch && stack.length > 0) {
      const rendered = finalizeFrame(stack.pop());
      if (stack.length > 0) {
        stack[stack.length - 1].buffer.push(rendered);
      } else {
        output.push(rendered);
      }
      continue;
    }

    pushLine(line);
  }

  while (stack.length > 0) {
    const rendered = finalizeFrame(stack.pop());
    if (stack.length > 0) {
      stack[stack.length - 1].buffer.push(rendered);
    } else {
      output.push(rendered);
    }
  }

  return output.join('\n');
}

function cleanPlainText(rawText) {
  let text = rawText;

  // Strip HTML comments and tags
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');
  text = text.replace(/<[^>]+>/g, ' ');

  // Strip Quarto fenced div lines if any remained
  text = text.replace(/^:{3,}.*$/gm, ' ');

  // Images: drop URLs and trailing Quarto attrs, keep meaningful alt text
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)(?:\{[^}]*\})?/g, (_m, alt) =>
    alt && alt.trim().length > 1 ? ` ${alt.trim()} ` : ' ',
  );

  // Links: keep label text, drop URL and trailing Quarto attrs
  text = text.replace(/\[([^\]]+)\]\([^)]+\)(?:\{[^}]*\})?/g, '$1');

  // Drop standalone Pandoc/Quarto attribute blocks on headings or paragraphs
  text = text.replace(/\{[.#][^}]*\}/g, ' ');

  // Drop Markdown table separator rows and pipe glyphs
  text = text.replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*$/gm, ' ');
  text = text.replace(/\|/g, ' ');

  // Drop math delimiters while keeping inner symbols readable
  text = text.replace(/\$\$/g, ' ');
  text = text.replace(/\$([^$\n]+)\$/g, '$1');

  // Protect inline code spans so Python `*args`, `**kwargs`, `__init__`, `a * b` survive emphasis stripping
  const codeSpans = [];
  text = text.replace(/`([^`\n]+)`/g, (_m, code) => {
    const token = `\u0000CODE${codeSpans.length}\u0000`;
    codeSpans.push(code);
    return token;
  });
  text = text.replace(/`+/g, ' ');

  // Strip genuine Markdown emphasis without touching `*args`, `**kwargs`, `25 * 4`, or `snake_case`
  text = text.replace(/(?<![\w*])\*\*([^*\s](?:[^*\n]*?[^*\s])?)\*\*(?![\w*])/g, '$1');
  text = text.replace(/(?<![\w*])\*([^*\s](?:[^*\n]*?[^*\s])?)\*(?![\w*])/g, '$1');
  text = text.replace(/(?<!\w)__([^_\s](?:[^_\n]*?[^_\s])?)__(?!\w)/g, '$1');
  text = text.replace(/(?<!\w)_([^_\s](?:[^_\n]*?[^_\s])?)_(?!\w)/g, '$1');

  // Restore inline code spans as plain text
  if (codeSpans.length > 0) {
    text = text.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => codeSpans[Number(idx)] ?? '');
  }

  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s*>\s?/gm, '');
  text = text.replace(/^\s*[-*+]\s+/gm, '');
  text = text.replace(/^\s*---+\s*$/gm, ' ');

  // Collapse whitespace
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

function truncateText(text, maxLen = MAX_CHUNK_TEXT_LENGTH) {
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= maxLen * 0.7 ? slice.slice(0, lastSpace) : slice;
  return cut.trim();
}

function chunkMarkdownDocument(body, subtitle) {
  const prepared = preprocessDivsForChunking(body);
  const lines = prepared.split('\n');
  const slugify = createSlugger();

  const chunks = [];
  let current = {
    heading: '',
    headingId: '',
    lines: subtitle ? [subtitle] : [],
  };

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let isMermaidFence = false;
  let isQuartoCell = false;
  let strippingOptions = false;
  let tabDepth = 0;

  const flushCurrent = () => {
    const cleaned = truncateText(cleanPlainText(current.lines.join('\n')));
    chunks.push({
      heading: current.heading,
      headingId: current.headingId,
      text: cleaned,
    });
  };

  for (const line of lines) {
    if (!inFence) {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})\s*(.*)$/);
      if (fenceMatch) {
        inFence = true;
        fenceChar = fenceMatch[1][0];
        fenceLen = fenceMatch[1].length;
        const spec = (fenceMatch[2] ?? '').trim().toLowerCase();
        isMermaidFence = spec.includes('mermaid');
        isQuartoCell =
          spec.startsWith('{') ||
          spec === 'python' ||
          spec === 'py' ||
          spec === 'pyodide' ||
          isMermaidFence;
        strippingOptions = isQuartoCell;
        continue;
      }

      if (line.trim() === '<!--TABSET_OPEN-->') {
        tabDepth += 1;
        continue;
      }
      if (line.trim() === '<!--TABSET_CLOSE-->') {
        tabDepth = Math.max(0, tabDepth - 1);
        continue;
      }

      if (tabDepth === 0) {
        const headingMatch = line.match(/^(#{2,3})\s+(.+?)\s*$/);
        if (headingMatch) {
          const text = stripInlineMarkdown(headingMatch[2]);
          if (text) {
            flushCurrent();
            current = {
              heading: text,
              headingId: slugify(text),
              lines: [],
            };
            continue;
          }
        }
      }

      current.lines.push(line);
      continue;
    }

    // Inside fenced code block
    const closeMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/);
    if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
      inFence = false;
      isMermaidFence = false;
      isQuartoCell = false;
      strippingOptions = false;
      continue;
    }

    // Skip Mermaid diagram DSL syntax and Quarto `#|` cell options
    if (isMermaidFence) continue;
    if (isQuartoCell && strippingOptions) {
      if (/^\s*#\|/.test(line)) continue;
      if (line.trim() !== '') strippingOptions = false;
    }

    current.lines.push(line);
  }

  flushCurrent();

  // Ensure root module record always has a readable excerpt when there is no intro prose
  if (chunks.length > 0 && !chunks[0].headingId && !chunks[0].text) {
    const firstNonEmpty = chunks.find((c, idx) => idx > 0 && c.text.trim().length > 0);
    if (firstNonEmpty) {
      chunks[0].text = truncateText(firstNonEmpty.text, 260);
    }
  }

  return chunks;
}

function collectVisibleModules(rawSections, context) {
  if (!Array.isArray(rawSections)) return;

  for (const rawSection of rawSections) {
    if (!rawSection || typeof rawSection !== 'object') continue;
    const sectionTitle = typeof rawSection.title === 'string' ? rawSection.title.trim() : '';
    const items = Array.isArray(rawSection.items) ? rawSection.items : [];

    for (const rawItem of items) {
      let slug;
      let overrideTitle;
      let visible = true;

      if (typeof rawItem === 'string') {
        slug = rawItem.trim();
      } else if (rawItem && typeof rawItem === 'object') {
        if (typeof rawItem.slug !== 'string' || !rawItem.slug.trim()) continue;
        slug = rawItem.slug.trim();
        if (typeof rawItem.title === 'string' && rawItem.title.trim()) {
          overrideTitle = rawItem.title.trim();
        }
        if (rawItem.visible === false) {
          visible = false;
        }
      } else {
        continue;
      }

      if (!visible) continue;

      const normalizedSlug = toPosixSlug(slug.replace(/^\/+|\/+$/g, ''));
      const filePath = path.join(coursesContentDir, context.courseSlug, `${normalizedSlug}.md`);
      if (!fs.existsSync(filePath)) {
        throw new Error(
          `Missing markdown file for visible module "${context.courseSlug}/${normalizedSlug}": ${filePath}`,
        );
      }

      context.modules.push({
        moduleSlug: normalizedSlug,
        sectionTitle,
        overrideTitle,
        filePath,
      });
    }

    if (Array.isArray(rawSection.subsections) && rawSection.subsections.length > 0) {
      collectVisibleModules(rawSection.subsections, context);
    }
  }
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

  const records = [];
  let visibleModulesCount = 0;

  for (const rawCourse of config.courses) {
    if (!rawCourse || typeof rawCourse !== 'object') continue;

    const courseSlug = typeof rawCourse.slug === 'string' ? rawCourse.slug.trim() : '';
    if (!courseSlug) continue;

    const context = { courseSlug, modules: [] };
    collectVisibleModules(rawCourse.sections ?? [], context);

    for (const mod of context.modules) {
      visibleModulesCount += 1;
      const rawMd = fs.readFileSync(mod.filePath, 'utf8');
      const { subtitle, body } = parseFrontmatter(rawMd, mod.moduleSlug);
      const chunks = chunkMarkdownDocument(body, subtitle);

      for (const chunk of chunks) {
        records.push({
          id: records.length,
          courseSlug,
          moduleSlug: mod.moduleSlug,
          ...(chunk.heading ? { heading: chunk.heading } : {}),
          ...(chunk.headingId ? { headingId: chunk.headingId } : {}),
          text: chunk.text,
        });
      }
    }
  }

  const serialized = `${JSON.stringify(records)}\n`;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, serialized, 'utf8');

  const byteSize = Buffer.byteLength(serialized, 'utf8');
  const kbSize = (byteSize / 1024).toFixed(1);

  console.log(
    `[gen-search-index] Generated ${records.length} records from ${visibleModulesCount} visible modules (${kbSize} KB) -> ${path.relative(repoRoot, outputPath).replace(/\\/g, '/')}`,
  );
}

main();
