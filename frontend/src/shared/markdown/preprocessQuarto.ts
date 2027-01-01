export interface TocHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface ParsedQuartoDocument {
  title: string | null;
  subtitle: string | null;
  body: string;
  headings: TocHeading[];
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function stripInlineMarkdown(text: string): string {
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

export function slugifyHeading(text: string): string {
  const cleaned = stripInlineMarkdown(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'section';
}

export function createSlugger() {
  const seen = new Map<string, number>();
  return (rawText: string): string => {
    const base = slugifyHeading(rawText);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count + 1}`;
  };
}

function parseFrontmatter(raw: string): {
  title: string | null;
  subtitle: string | null;
  content: string;
} {
  const normalized = raw.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) {
    return { title: null, subtitle: null, content: normalized };
  }

  const fmBlock = match[1];
  const content = normalized.slice(match[0].length);

  const extractField = (key: string): string | null => {
    const fieldMatch = fmBlock.match(new RegExp(`^\\s*${key}\\s*:\\s*(.+?)\\s*$`, 'm'));
    if (!fieldMatch) return null;
    let val = fieldMatch[1].trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    return val || null;
  };

  return {
    title: extractField('title'),
    subtitle: extractField('subtitle'),
    content,
  };
}

function parseDivAttributes(attrString: string): {
  classes: string[];
  attrs: Record<string, string>;
} {
  const classes: string[] = [];
  const attrs: Record<string, string> = {};

  const attrRegex = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g;
  let remaining = attrString;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrString)) !== null) {
    const key = match[1];
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = value;
  }
  remaining = remaining.replace(attrRegex, ' ');

  for (const token of remaining.split(/\s+/)) {
    if (token.startsWith('.') && token.length > 1) {
      classes.push(token.slice(1));
    }
  }

  return { classes, attrs };
}

function normalizeAssetUrl(rawUrl: string, courseSlug: string): string {
  const trimmed = rawUrl.trim();
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('#')
  ) {
    return trimmed;
  }

  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');

  // Legacy absolute paths from Quarto repo: /courses/be-course/sources/...
  const legacyCourseMatch = trimmed.match(/^\/?courses\/(be|ebd|math)-course\/sources\/(.+)$/);
  if (legacyCourseMatch) {
    return `${base}courses/${legacyCourseMatch[1]}/sources/${legacyCourseMatch[2]}`;
  }

  // Already normalized /courses/{slug}/sources/...
  const modernCourseMatch = trimmed.match(/^\/?courses\/(be|ebd|math)\/sources\/(.+)$/);
  if (modernCourseMatch) {
    return `${base}courses/${modernCourseMatch[1]}/sources/${modernCourseMatch[2]}`;
  }

  // Relative paths: ../sources/..., ../../sources/..., ./sources/..., sources/...
  const relativeMatch = trimmed.match(/^(?:\.\.\/|\.\/)*sources\/(.+)$/);
  if (relativeMatch) {
    return `${base}courses/${courseSlug}/sources/${relativeMatch[1]}`;
  }

  return trimmed;
}

function transformTabsetBody(innerMarkdown: string): string {
  const lines = innerMarkdown.split('\n');
  let tabHeadingLevel: number | null = null;
  let inCodeFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inCodeFence) {
        inCodeFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        inCodeFence = false;
      }
      continue;
    }
    if (!inCodeFence) {
      const headingMatch = line.match(/^(#{2,4})\s+(.+?)\s*$/);
      if (headingMatch) {
        tabHeadingLevel = headingMatch[1].length;
        break;
      }
    }
  }

  if (tabHeadingLevel === null) {
    return `<quarto-tabset>\n\n<quarto-tab data-label="Tab 1">\n\n${innerMarkdown.trim()}\n\n</quarto-tab>\n\n</quarto-tabset>`;
  }

  const tabs: Array<{ label: string; lines: string[] }> = [];
  let currentTab: { label: string; lines: string[] } | null = null;
  inCodeFence = false;

  const headingRegex = new RegExp(`^#{${tabHeadingLevel}}\\s+(.+?)\\s*$`);

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inCodeFence) {
        inCodeFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        inCodeFence = false;
      }
      if (currentTab) currentTab.lines.push(line);
      continue;
    }

    if (!inCodeFence) {
      const hMatch = line.match(headingRegex);
      if (hMatch) {
        currentTab = { label: stripInlineMarkdown(hMatch[1]), lines: [] };
        tabs.push(currentTab);
        continue;
      }
    }

    if (currentTab) {
      currentTab.lines.push(line);
    }
  }

  if (tabs.length === 0) {
    return innerMarkdown;
  }

  const renderedTabs = tabs
    .map(
      (tab) =>
        `<quarto-tab data-label="${escapeHtmlAttr(tab.label)}">\n\n${tab.lines
          .join('\n')
          .trim()}\n\n</quarto-tab>`,
    )
    .join('\n\n');

  return `<quarto-tabset>\n\n${renderedTabs}\n\n</quarto-tabset>`;
}

interface DivFrame {
  colons: number;
  kind: 'callout' | 'tabset' | 'columns' | 'column' | 'generic';
  openTag: string;
  closeTag: string;
  hasExplicitTitle?: boolean;
  buffer: string[];
}

function finalizeDivFrame(frame: DivFrame): string {
  const inner = frame.buffer.join('\n').trim();
  if (frame.kind === 'tabset') {
    return transformTabsetBody(inner);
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
        const openWithTitle = frame.openTag.replace(
          />$/,
          ` data-title="${escapeHtmlAttr(inferredTitle)}">`,
        );
        return `${openWithTitle}\n\n${remaining}\n\n${frame.closeTag}`;
      }
    }
  }
  return `${frame.openTag}\n\n${inner}\n\n${frame.closeTag}`;
}

function transformQuartoFencedDivs(markdown: string): string {
  const lines = markdown.split('\n');
  const output: string[] = [];
  const stack: DivFrame[] = [];

  let inCodeFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  const pushLine = (line: string) => {
    if (stack.length > 0) {
      stack[stack.length - 1].buffer.push(line);
    } else {
      output.push(line);
    }
  };

  for (const line of lines) {
    // Track code fences so we never misinterpret ::: inside code blocks
    const codeFenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (codeFenceMatch) {
      const marker = codeFenceMatch[1];
      if (!inCodeFence) {
        inCodeFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        inCodeFence = false;
      }
      pushLine(line);
      continue;
    }

    if (inCodeFence) {
      pushLine(line);
      continue;
    }

    // Check opening fenced div: ::: {.callout-...} or :::{.callout-...}
    const openMatch = line.match(/^(:{3,})\s*\{([^}]+)\}\s*$/);
    if (openMatch) {
      const colons = openMatch[1].length;
      const { classes, attrs } = parseDivAttributes(openMatch[2]);

      const calloutClass = classes.find((c) => c.startsWith('callout-'));
      if (calloutClass) {
        const variant = calloutClass.replace(/^callout-/, '');
        const attrPairs = [`data-variant="${escapeHtmlAttr(variant)}"`];
        if (attrs.title) attrPairs.push(`data-title="${escapeHtmlAttr(attrs.title)}"`);
        if (attrs.collapse) attrPairs.push(`data-collapse="${escapeHtmlAttr(attrs.collapse)}"`);
        if (attrs.appearance)
          attrPairs.push(`data-appearance="${escapeHtmlAttr(attrs.appearance)}"`);

        stack.push({
          colons,
          kind: 'callout',
          openTag: `<quarto-callout ${attrPairs.join(' ')}>`,
          closeTag: '</quarto-callout>',
          hasExplicitTitle: Boolean(attrs.title),
          buffer: [],
        });
        continue;
      }

      if (classes.includes('panel-tabset')) {
        stack.push({
          colons,
          kind: 'tabset',
          openTag: '',
          closeTag: '',
          buffer: [],
        });
        continue;
      }

      if (classes.includes('columns')) {
        stack.push({
          colons,
          kind: 'columns',
          openTag: '<quarto-columns>',
          closeTag: '</quarto-columns>',
          buffer: [],
        });
        continue;
      }

      if (classes.includes('column')) {
        stack.push({
          colons,
          kind: 'column',
          openTag: '<quarto-column>',
          closeTag: '</quarto-column>',
          buffer: [],
        });
        continue;
      }

      stack.push({
        colons,
        kind: 'generic',
        openTag: `<div class="${escapeHtmlAttr(classes.join(' '))}">`,
        closeTag: '</div>',
        buffer: [],
      });
      continue;
    }

    // Check closing fenced div: ::: (or more colons)
    const closeMatch = line.match(/^(:{3,})\s*$/);
    if (closeMatch && stack.length > 0) {
      const frame = stack.pop()!;
      const rendered = finalizeDivFrame(frame);

      if (stack.length > 0) {
        stack[stack.length - 1].buffer.push(rendered);
      } else {
        output.push(rendered);
      }
      continue;
    }

    pushLine(line);
  }

  // Flush any unclosed frames defensively
  while (stack.length > 0) {
    const frame = stack.pop()!;
    const rendered = finalizeDivFrame(frame);
    if (stack.length > 0) {
      stack[stack.length - 1].buffer.push(rendered);
    } else {
      output.push(rendered);
    }
  }

  let result = output.join('\n');

  // Wrap consecutive standalone <quarto-column> blocks in <quarto-columns>
  // (legacy Quarto files sometimes omit the outer :::: {.columns} wrapper)
  result = result.replace(
    /(?<!<quarto-columns>\s*)(<quarto-column>[\s\S]*?<\/quarto-column>(?:\s*<quarto-column>[\s\S]*?<\/quarto-column>)+)(?!\s*<\/quarto-columns>)/g,
    '<quarto-columns>\n\n$1\n\n</quarto-columns>',
  );

  return result;
}

function normalizeCodeFences(markdown: string): string {
  const lines = markdown.split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let isQuartoCell = false;
  let isPyodideCell = false;
  let openFenceIdx: number | null = null;
  let strippingOptions = false;

  for (const line of lines) {
    if (!inFence) {
      // Match Quarto-style code fence: ```{pyodide}, ```{mermaid}, ```{.csv filename="..." .collapsed}
      const quartoFence = line.match(/^(\s*)(`{3,}|~{3,})\s*\{([^}]+)\}\s*$/);
      if (quartoFence) {
        const indent = quartoFence[1];
        const ticks = quartoFence[2];
        const spec = quartoFence[3].trim();

        inFence = true;
        fenceChar = ticks[0];
        fenceLen = ticks.length;
        isQuartoCell = true;
        strippingOptions = true;

        // Parse language, filename, collapsed
        const filenameMatch = spec.match(/filename\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/);
        const filename = filenameMatch?.[1] ?? filenameMatch?.[2] ?? filenameMatch?.[3];
        const collapsed = /\.collapsed\b/.test(spec);

        const langToken = spec
          .replace(/filename\s*=\s*(?:"[^"]*"|'[^']*'|\S+)/g, '')
          .replace(/\.collapsed\b/g, '')
          .trim()
          .split(/\s+/)[0]
          ?.replace(/^\./, '') || 'text';

        const metaParts = [langToken];
        if (filename) metaParts.push(`filename=${filename}`);
        if (collapsed) metaParts.push('collapsed=true');

        openFenceIdx = out.length;
        isPyodideCell = langToken.toLowerCase() === 'pyodide';
        out.push(`${indent}${ticks}${metaParts.join('|')}`);
        continue;
      }

      const regularFence = line.match(/^(\s*)(`{3,}|~{3,})\s*([a-zA-Z0-9_-]*)/);
      if (regularFence) {
        inFence = true;
        fenceChar = regularFence[2][0];
        fenceLen = regularFence[2].length;
        const lang = (regularFence[3] || '').toLowerCase();
        isQuartoCell = lang === 'python' || lang === 'py' || lang === 'pyodide' || lang === 'mermaid';
        isPyodideCell = lang === 'pyodide';
        strippingOptions = isQuartoCell;
        openFenceIdx = out.length;
        out.push(line);
        continue;
      }

      out.push(line);
    } else {
      const closeMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
        inFence = false;
        isQuartoCell = false;
        isPyodideCell = false;
        openFenceIdx = null;
        strippingOptions = false;
        out.push(line);
        continue;
      }

      // Preserve #| autorun: true metadata on Pyodide cells while stripping directive lines from body
      if (isQuartoCell && strippingOptions) {
        if (/^\s*#\|/.test(line)) {
          if (
            isPyodideCell &&
            openFenceIdx !== null &&
            /^\s*#\|\s*autorun\s*:\s*true\b/i.test(line) &&
            !out[openFenceIdx].includes('|autorun=true')
          ) {
            out[openFenceIdx] = `${out[openFenceIdx]}|autorun=true`;
          }
          continue;
        }
        if (line.trim() !== '') {
          strippingOptions = false;
        }
      }

      out.push(line);
    }
  }

  return out.join('\n');
}

function rewriteMediaAndLinks(markdown: string, courseSlug: string): string {
  // Process outside of fenced code blocks
  const lines = markdown.split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        inFence = false;
      }
      out.push(line);
      continue;
    }

    if (!inFence) {
      // Rewrite Markdown images: ![alt](url){fig-align="center"} (strip trailing Quarto attrs)
      line = line.replace(
        /!\[([^\]]*)\]\(([^)\s]+)([^)]*)\)(?:\{[^}]*\})?/g,
        (_m, alt, url, rest) => {
          const resolved = normalizeAssetUrl(url, courseSlug);
          return `![${alt}](${resolved}${rest})`;
        },
      );

      // Rewrite HTML <img src="...">
      line = line.replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'])/gi, (_m, pre, url, post) => {
        return `${pre}${normalizeAssetUrl(url, courseSlug)}${post}`;
      });

      // Rewrite Quarto CTA button links: [Label](path.qmd){.btn .btn-primary}
      line = line.replace(
        /\[([^\]]+)\]\(([^)]+\.qmd)\)\{[^}]*\.btn[^}]*\}/g,
        (_m, label, href) => {
          const cleanSlug = href.replace(/^\.?\//, '').replace(/\.qmd$/i, '');
          return `<a href="/courses/${courseSlug}/${cleanSlug}" class="course-cta-link">${label}</a>`;
        },
      );

      // Rewrite other relative .qmd links (with optional trailing Quarto attrs): [Label](path.qmd){...}
      line = line.replace(/\[([^\]]+)\]\(([^)\s]+\.qmd)\)(?:\{[^}]*\})?/g, (_m, label, href) => {
        if (href.startsWith('http://') || href.startsWith('https://')) {
          return `[${label}](${href})`;
        }
        const cleanSlug = href.replace(/^\.?\//, '').replace(/\.qmd$/i, '');
        return `[${label}](/courses/${courseSlug}/${cleanSlug})`;
      });

      // Strip trailing Pandoc/Quarto attribute blocks on external/other links: [Label](url){target="_blank"}
      line = line.replace(
        /(?<!!)\[([^\]]+)\]\(([^)\s]+)\)\{[^}]*\}/g,
        (_m, label, url) => `[${label}](${url})`,
      );

      // Rewrite asset download links to sources/
      line = line.replace(
        /(?<!!)\[([^\]]+)\]\(([^)\s]*sources\/[^)\s]+)\)/g,
        (_m, label, url) => {
          return `[${label}](${normalizeAssetUrl(url, courseSlug)})`;
        },
      );
    }

    out.push(line);
  }

  return out.join('\n');
}

function extractHeadings(markdown: string): TocHeading[] {
  const headings: TocHeading[] = [];
  const slugify = createSlugger();
  const lines = markdown.split('\n');

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let tabDepth = 0;

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        inFence = false;
      }
      continue;
    }

    if (inFence) continue;

    if (line.trim().startsWith('<quarto-tabset')) {
      tabDepth += 1;
      continue;
    }
    if (line.trim().startsWith('</quarto-tabset>')) {
      tabDepth = Math.max(0, tabDepth - 1);
      continue;
    }

    if (tabDepth > 0) continue;

    const match = line.match(/^(#{2,3})\s+(.+?)\s*$/);
    if (match) {
      const level = match[1].length as 2 | 3;
      const text = stripInlineMarkdown(match[2]);
      if (text) {
        headings.push({
          id: slugify(text),
          text,
          level,
        });
      }
    }
  }

  return headings;
}

export function preprocessQuarto(rawMarkdown: string, courseSlug: string): ParsedQuartoDocument {
  const { title, subtitle, content } = parseFrontmatter(rawMarkdown);
  const withNormalizedFences = normalizeCodeFences(content);
  const withQuartoDivs = transformQuartoFencedDivs(withNormalizedFences);
  const body = rewriteMediaAndLinks(withQuartoDivs, courseSlug);
  const headings = extractHeadings(body);

  return {
    title,
    subtitle,
    body,
    headings,
  };
}
