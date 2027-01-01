import 'katex/dist/katex.min.css';
import './prose.css';

import { Component, lazy, type ReactNode, Suspense, useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Link } from 'react-router-dom';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import { Callout } from './Callout';
import { CodeBlock } from './CodeBlock';
import { MermaidDiagram } from './MermaidDiagram';
import { createSlugger } from './preprocessQuarto';
import { registerPrintTask } from './printMode';
import { TabSet } from './TabSet';

type PyodideCellModule = { default: (typeof import('./PyodideCell'))['PyodideCell'] };

let pyodideCellPromise: Promise<PyodideCellModule> | null = null;

function loadPyodideCell(): Promise<PyodideCellModule> {
  if (!pyodideCellPromise) {
    pyodideCellPromise = import('./PyodideCell')
      .then((m) => ({ default: m.PyodideCell }))
      .catch((err) => {
        pyodideCellPromise = null;
        throw err;
      });
    registerPrintTask(pyodideCellPromise);
  }
  return pyodideCellPromise;
}

const LazyPyodideCell = lazy(loadPyodideCell);

interface PyodideErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

class PyodideErrorBoundary extends Component<PyodideErrorBoundaryProps, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export interface MarkdownRendererProps {
  markdown: string;
}

function parseCodeMeta(className?: string): {
  language: string;
  filename?: string;
  collapsed: boolean;
  autoRun: boolean;
} {
  if (!className) {
    return { language: 'text', collapsed: false, autoRun: false };
  }

  const match = className.match(/language-([^\s]+)/);
  if (!match) {
    return { language: 'text', collapsed: false, autoRun: false };
  }

  const parts = match[1].split('|');
  const language = parts[0] || 'text';
  let filename: string | undefined;
  let collapsed = false;
  let autoRun = false;

  for (const part of parts.slice(1)) {
    if (part.startsWith('filename=')) {
      filename = part.slice('filename='.length);
    } else if (part === 'collapsed=true') {
      collapsed = true;
    } else if (part === 'autorun=true') {
      autoRun = true;
    }
  }

  return { language, filename, collapsed, autoRun };
}

type ExtendedComponents = Components & {
  'quarto-callout'?: (props: Record<string, unknown> & { children?: ReactNode }) => ReactNode;
  'quarto-tabset'?: (props: Record<string, unknown> & { children?: ReactNode }) => ReactNode;
  'quarto-tab'?: (props: Record<string, unknown> & { children?: ReactNode }) => ReactNode;
  'quarto-columns'?: (props: Record<string, unknown> & { children?: ReactNode }) => ReactNode;
  'quarto-column'?: (props: Record<string, unknown> & { children?: ReactNode }) => ReactNode;
};

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function extractHastText(node: HastNode): string {
  if (node.type === 'text') return node.value ?? '';
  if (!Array.isArray(node.children)) return '';
  return node.children.map(extractHastText).join('');
}

function rehypeHeadingIds() {
  return (tree: HastNode) => {
    const slugify = createSlugger();

    const walk = (node: HastNode, inTabset: boolean) => {
      const nextInTabset = inTabset || node.tagName === 'quarto-tabset';

      if (
        !nextInTabset &&
        node.type === 'element' &&
        (node.tagName === 'h2' || node.tagName === 'h3')
      ) {
        const text = extractHastText(node);
        node.properties = node.properties ?? {};
        node.properties.id = slugify(text);
      }

      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          walk(child, nextInTabset);
        }
      }
    };

    walk(tree, false);
  };
}

export function MarkdownRenderer({ markdown }: MarkdownRendererProps) {
  const components = useMemo<ExtendedComponents>(
    () => ({
      h2: ({ id, children, ...rest }) => (
        <h2 id={id} {...rest}>
          {id && (
            <a href={`#${id}`} className="course-heading-anchor" aria-label="Посилання на розділ">
              #
            </a>
          )}
          {children}
        </h2>
      ),
      h3: ({ id, children, ...rest }) => (
        <h3 id={id} {...rest}>
          {id && (
            <a href={`#${id}`} className="course-heading-anchor" aria-label="Посилання на розділ">
              #
            </a>
          )}
          {children}
        </h3>
      ),
      a: ({ href, className, children, ...rest }) => {
        if (href?.startsWith('/courses/')) {
          return (
            <Link to={href} className={className}>
              {children}
            </Link>
          );
        }
        const isExternal = href && (href.startsWith('http://') || href.startsWith('https://'));
        return (
          <a
            href={href}
            className={className}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            {...rest}
          >
            {children}
          </a>
        );
      },
      pre: ({ children }) => {
        // Unwrap <pre> so CodeBlock / PyodideCell / MermaidDiagram control their own container
        return <>{children}</>;
      },
      code: ({ className, children, ...rest }) => {
        const rawText = String(children ?? '');
        const isBlock = Boolean(className?.includes('language-')) || rawText.includes('\n');

        if (!isBlock) {
          return (
            <code className="course-inline-code" {...rest}>
              {children}
            </code>
          );
        }

        const { language, filename, collapsed, autoRun } = parseCodeMeta(className);
        const lowerLang = language.toLowerCase();

        if (lowerLang === 'pyodide') {
          const cleanCode = rawText.replace(/^\n+|\n+$/g, '');
          const staticFallback = <CodeBlock code={cleanCode} language="python" />;
          return (
            <PyodideErrorBoundary fallback={staticFallback}>
              <Suspense fallback={staticFallback}>
                <LazyPyodideCell initialCode={rawText} autoRun={autoRun} />
              </Suspense>
            </PyodideErrorBoundary>
          );
        }

        if (lowerLang === 'mermaid') {
          return <MermaidDiagram chart={rawText} />;
        }

        return (
          <CodeBlock
            code={rawText}
            language={language}
            filename={filename}
            collapsed={collapsed}
          />
        );
      },
      table: ({ children, ...rest }) => (
        <div className="course-table-wrap">
          <table {...rest}>{children}</table>
        </div>
      ),
      img: ({ src, alt, ...rest }) => (
        <img src={src} alt={alt ?? ''} loading="lazy" className="course-img" {...rest} />
      ),
      'quarto-callout': (props) => {
        const variant = typeof props['data-variant'] === 'string' ? props['data-variant'] : 'note';
        const title = typeof props['data-title'] === 'string' ? props['data-title'] : undefined;
        const collapsible = props['data-collapse'] === 'true';
        const appearance =
          typeof props['data-appearance'] === 'string' ? props['data-appearance'] : 'default';

        return (
          <Callout
            variant={variant}
            title={title}
            collapsible={collapsible}
            appearance={appearance}
          >
            {props.children}
          </Callout>
        );
      },
      'quarto-tabset': ({ children }) => <TabSet>{children}</TabSet>,
      'quarto-tab': ({ children }) => <>{children}</>,
      'quarto-columns': ({ children }) => <div className="course-columns">{children}</div>,
      'quarto-column': ({ children }) => <div className="course-column">{children}</div>,
    }),
    [],
  );

  return (
    <div className="course-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeRaw, rehypeHeadingIds, rehypeKatex]}
        components={components}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
