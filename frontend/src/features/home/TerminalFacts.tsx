import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Terminal } from 'lucide-react';
import { Button, GlassPanel } from '@/shared/ui';
import styles from './Home.module.css';

const PYTHON_TRIVIA: readonly string[] = [
  "Python is named after the British comedy troupe 'Monty Python's Flying Circus', not the snake.",
  "Typing 'import this' in any Python shell reveals 'The Zen of Python' — 19 guiding design aphorisms by Tim Peters.",
  "Python's default sorting algorithm is 'Timsort', invented by Tim Peters in 2002. It is now also standard in Java and V8.",
  "Executing 'import antigravity' in Python opens xkcd comic #353 in your default web browser.",
  'In Python, integers have arbitrary precision (bignums), meaning calculations like 2**1000 never experience integer overflow.',
  'Functions and classes in Python are first-class objects — they can be passed as arguments, stored in data structures, and returned dynamically.',
  "The first computer bug was an actual moth found trapped inside the Harvard Mark II computer relay in 1947 by Grace Hopper's team.",
  'Python supports multiple assignment unpacking: `a, b = b, a` swaps two variables without needing a temporary variable.',
  'Guido van Rossum developed Python over Christmas break in December 1989 as a hobby project to keep him occupied.',
  'In Python, the `else` clause can be attached not only to `if`, but also to `for`, `while`, and `try` blocks.',
];

export function TerminalFacts() {
  const [factIndex, setFactIndex] = useState(0);
  const [displayed, setDisplayed] = useState('');

  const nextFact = useCallback(() => {
    setFactIndex((prev) => (prev + 1) % PYTHON_TRIVIA.length);
  }, []);

  useEffect(() => {
    const fullText = PYTHON_TRIVIA[factIndex] ?? '';
    let charIdx = 0;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;

    setDisplayed('');

    const typeTimer = setInterval(() => {
      charIdx += 1;
      setDisplayed(fullText.slice(0, charIdx));
      if (charIdx >= fullText.length) {
        clearInterval(typeTimer);
        holdTimer = setTimeout(() => {
          setFactIndex((prev) => (prev + 1) % PYTHON_TRIVIA.length);
        }, 8500);
      }
    }, 14);

    return () => {
      clearInterval(typeTimer);
      if (holdTimer) clearTimeout(holdTimer);
    };
  }, [factIndex]);

  return (
    <GlassPanel
      padding="sm"
      radius="md"
      className="rounded-[12px] border-border-glass bg-bg-panel font-mono"
    >
      <div className="mb-2 flex min-w-0 items-center justify-between gap-2 border-b border-border-subtle pb-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-accent">
          <Terminal size={13} strokeWidth={2} className="shrink-0" />
          <span className="truncate">terminal@user:~$ ./fetch_fun_facts.sh</span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[11px] tabular-nums text-text-dim">
            [{String(factIndex + 1).padStart(2, '0')}/
            {String(PYTHON_TRIVIA.length).padStart(2, '0')}]
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={nextFact}
            aria-label="Next fact"
            className="hidden h-6 px-2 text-[11px] sm:inline-flex"
          >
            <RefreshCw size={11} strokeWidth={2} />
            <span>next</span>
          </Button>
        </div>
      </div>

      <div className="min-h-[4.25rem] pt-1 text-[13.5px] leading-relaxed text-text-main">
        <span className="mr-2 font-semibold text-[var(--status-success-fg)]">
          [OK]
        </span>
        <span>{displayed}</span>
        <span className={styles.terminalCursor} aria-hidden="true" />
      </div>
    </GlassPanel>
  );
}
