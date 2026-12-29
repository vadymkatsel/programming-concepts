import * as Collapsible from '@radix-ui/react-collapsible';
import { Check, ChevronRight, Copy, FileCode2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { HighlighterCore } from 'shiki/core';
import { registerPrintTask, useIsPrinting } from './printMode';
import { useIsDarkTheme } from './useIsDarkTheme';

export interface CodeBlockProps {
  code: string;
  language?: string;
  filename?: string;
  collapsed?: boolean;
}

type SupportedLang = 'python' | 'json' | 'bash' | 'csv' | 'markdown';

const LANG_ALIASES: Record<string, string> = {
  py: 'python',
  python3: 'python',
  sh: 'bash',
  shell: 'bash',
  md: 'markdown',
  txt: 'text',
  plaintext: 'text',
};

const SUPPORTED_LANGS = new Set<SupportedLang>(['python', 'json', 'bash', 'csv', 'markdown']);

let highlighterPromise: Promise<HighlighterCore> | null = null;

function getLeanHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const [
        { createHighlighterCore },
        { createJavaScriptRegexEngine },
        darkTheme,
        lightTheme,
        pythonLang,
        jsonLang,
        bashLang,
        csvLang,
        markdownLang,
      ] = await Promise.all([
        import('shiki/core'),
        import('shiki/engine/javascript'),
        import('@shikijs/themes/github-dark-default'),
        import('@shikijs/themes/github-light-default'),
        import('@shikijs/langs/python'),
        import('@shikijs/langs/json'),
        import('@shikijs/langs/bash'),
        import('@shikijs/langs/csv'),
        import('@shikijs/langs/markdown'),
      ]);

      return createHighlighterCore({
        themes: [darkTheme.default, lightTheme.default],
        langs: [
          pythonLang.default,
          jsonLang.default,
          bashLang.default,
          csvLang.default,
          markdownLang.default,
        ],
        engine: createJavaScriptRegexEngine(),
      });
    })().catch((err) => {
      highlighterPromise = null;
      throw err;
    });
  }
  return highlighterPromise;
}

function normalizeLang(lang?: string): string {
  if (!lang) return 'text';
  const lower = lang.trim().toLowerCase();
  return LANG_ALIASES[lower] ?? lower;
}

export function CodeBlock({
  code,
  language = 'text',
  filename,
  collapsed = false,
}: CodeBlockProps) {
  const isDark = useIsDarkTheme();
  const isPrinting = useIsPrinting();
  const [highlightedHtml, setHighlightedHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(!collapsed);
  const isExpanded = isPrinting || open;

  const normalizedLang = normalizeLang(language);
  const trimmedCode = code.replace(/\n$/, '');

  useEffect(() => {
    if (!isExpanded || !SUPPORTED_LANGS.has(normalizedLang as SupportedLang)) {
      setHighlightedHtml(null);
      return;
    }

    let cancelled = false;

    async function highlight() {
      try {
        const highlighter = await getLeanHighlighter();
        const theme = isDark ? 'github-dark-default' : 'github-light-default';
        const html = highlighter.codeToHtml(trimmedCode, {
          lang: normalizedLang,
          theme,
        });
        if (!cancelled) {
          setHighlightedHtml(html);
        }
      } catch {
        if (!cancelled) {
          setHighlightedHtml(null);
        }
      }
    }

    const task = highlight();
    if (isPrinting) {
      registerPrintTask(task);
    }

    return () => {
      cancelled = true;
    };
  }, [trimmedCode, normalizedLang, isDark, isExpanded, isPrinting]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(trimmedCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const codeBody = (
    <div className="course-codeblock__content">
      {highlightedHtml ? (
        <div
          className="course-codeblock__shiki"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      ) : (
        <pre className="course-codeblock__fallback">
          <code>{trimmedCode}</code>
        </pre>
      )}
    </div>
  );

  if (collapsed) {
    return (
      <Collapsible.Root open={isExpanded} onOpenChange={setOpen} className="course-codeblock">
        <div className="course-codeblock__header">
          <Collapsible.Trigger className="course-codeblock__collapse-btn" type="button">
            <ChevronRight
              size={14}
              strokeWidth={1.75}
              className={`course-codeblock__chevron ${isExpanded ? 'is-open' : ''}`}
              aria-hidden
            />
            <FileCode2 size={14} strokeWidth={1.75} aria-hidden />
            <span className="course-codeblock__filename">
              {filename ?? `${normalizedLang.toUpperCase()} file`}
            </span>
            <span className="course-codeblock__lang">{normalizedLang}</span>
          </Collapsible.Trigger>
          <button
            type="button"
            onClick={handleCopy}
            className="course-codeblock__copy"
            aria-label="Copy code"
          >
            {copied ? (
              <>
                <Check size={13} strokeWidth={1.75} aria-hidden />
                <span>COPIED</span>
              </>
            ) : (
              <>
                <Copy size={13} strokeWidth={1.75} aria-hidden />
                <span>COPY</span>
              </>
            )}
          </button>
        </div>
        <Collapsible.Content>{codeBody}</Collapsible.Content>
      </Collapsible.Root>
    );
  }

  return (
    <div className="course-codeblock">
      <div className="course-codeblock__header">
        <div className="course-codeblock__meta">
          {filename && <span className="course-codeblock__filename">{filename}</span>}
          <span className="course-codeblock__lang">{normalizedLang}</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="course-codeblock__copy"
          aria-label="Copy code"
        >
          {copied ? (
            <>
              <Check size={13} strokeWidth={1.75} aria-hidden />
              <span>COPIED</span>
            </>
          ) : (
            <>
              <Copy size={13} strokeWidth={1.75} aria-hidden />
              <span>COPY</span>
            </>
          )}
        </button>
      </div>
      {codeBody}
    </div>
  );
}
