import { AlertTriangle, GitBranch } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { isPrintingActive, registerPrintTask, useIsPrinting } from './printMode';
import { useIsDarkTheme } from './useIsDarkTheme';

export interface MermaidDiagramProps {
  chart: string;
}

export function MermaidDiagram({ chart }: MermaidDiagramProps) {
  const isDark = useIsDarkTheme();
  const isPrinting = useIsPrinting();
  const rawId = useId();
  const diagramId = `mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const activeTaskRef = useRef<Promise<void> | null>(null);

  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const trimmedChart = chart.trim();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    async function renderChart() {
      try {
        const mermaidModule = await import('mermaid');
        const mermaid = mermaidModule.default;

        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: isDark ? 'dark' : 'default',
          fontFamily: "'JetBrains Mono', 'Ubuntu', sans-serif",
          themeVariables: isDark
            ? {
                primaryColor: '#131724',
                primaryTextColor: '#f1f5f9',
                primaryBorderColor: '#FF6500',
                lineColor: '#64748b',
                secondaryColor: '#0c0e17',
                tertiaryColor: '#111522',
                background: 'transparent',
              }
            : {
                primaryColor: '#FFF5EE',
                primaryTextColor: '#413C3A',
                primaryBorderColor: '#F97316',
                lineColor: '#78716c',
                secondaryColor: '#F5EFEF',
                tertiaryColor: '#FCF7F8',
                background: 'transparent',
              },
        });

        const uniqueRenderId = `${diagramId}-${isDark ? 'dark' : 'light'}-${Date.now()}`;
        const { svg: renderedSvg } = await mermaid.render(uniqueRenderId, trimmedChart);

        if (!cancelled) {
          setSvg(renderedSvg);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to render Mermaid diagram');
          setLoading(false);
        }
      }
    }

    const task = renderChart();
    activeTaskRef.current = task;
    void task.finally(() => {
      if (activeTaskRef.current === task) {
        activeTaskRef.current = null;
      }
    });
    if (isPrintingActive()) {
      registerPrintTask(task);
    }

    return () => {
      cancelled = true;
    };
  }, [trimmedChart, isDark, diagramId]);

  useEffect(() => {
    if (isPrinting && activeTaskRef.current) {
      registerPrintTask(activeTaskRef.current);
    }
  }, [isPrinting]);

  return (
    <div className="course-mermaid">
      <div className="course-mermaid__header">
        <GitBranch size={13} strokeWidth={1.75} aria-hidden />
        <span>MERMAID DIAGRAM</span>
      </div>
      {loading && !svg && <div className="course-mermaid__status">Rendering diagram...</div>}
      {error && (
        <div className="course-mermaid__error">
          <div className="course-mermaid__error-title">
            <AlertTriangle size={14} strokeWidth={1.75} aria-hidden />
            <span>Diagram render error</span>
          </div>
          <pre className="course-mermaid__raw">{trimmedChart}</pre>
        </div>
      )}
      {!error && svg && (
        <div className="course-mermaid__canvas" dangerouslySetInnerHTML={{ __html: svg }} />
      )}
    </div>
  );
}
