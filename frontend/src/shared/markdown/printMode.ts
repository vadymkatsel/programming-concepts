import { useSyncExternalStore } from 'react';

const PRINT_ATTR = 'data-printing';
const PRINT_TASK_TIMEOUT_MS = 2500;
const PRINT_PAINT_SETTLE_MS = 40;

let printingState = false;
let isPrintFlowActive = false;
let globalListenersAttached = false;

const subscribers = new Set<() => void>();
const pendingTasks = new Set<Promise<unknown>>();

function notifySubscribers(): void {
  for (const callback of subscribers) {
    callback();
  }
}

function setPrintingState(next: boolean): void {
  const changed = printingState !== next;
  printingState = next;

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (next) {
      root.setAttribute(PRINT_ATTR, 'true');
    } else {
      root.removeAttribute(PRINT_ATTR);
    }
  }

  if (changed) {
    notifySubscribers();
  }
}

function handleGlobalBeforePrint(): void {
  setPrintingState(true);
}

function handleGlobalAfterPrint(): void {
  if (!isPrintFlowActive) {
    setPrintingState(false);
  }
}

function subscribePrinting(callback: () => void): () => void {
  subscribers.add(callback);

  if (!globalListenersAttached && typeof window !== 'undefined') {
    if (typeof document !== 'undefined') {
      printingState = document.documentElement.getAttribute(PRINT_ATTR) === 'true';
    }
    window.addEventListener('beforeprint', handleGlobalBeforePrint);
    window.addEventListener('afterprint', handleGlobalAfterPrint);
    globalListenersAttached = true;
  }

  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0 && globalListenersAttached && typeof window !== 'undefined') {
      window.removeEventListener('beforeprint', handleGlobalBeforePrint);
      window.removeEventListener('afterprint', handleGlobalAfterPrint);
      globalListenersAttached = false;
    }
  };
}

function getPrintingSnapshot(): boolean {
  return printingState;
}

function getServerPrintingSnapshot(): boolean {
  return false;
}

function waitFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    let remaining = count;
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) {
        resolve();
      } else {
        window.requestAnimationFrame(step);
      }
    };
    window.requestAnimationFrame(step);
  });
}

function sanitizePdfTitle(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function registerPrintTask(task: Promise<unknown>): void {
  pendingTasks.add(task);
  const done = () => {
    pendingTasks.delete(task);
  };
  task.then(done, done);
}

export async function waitForPrintTasks(timeoutMs = PRINT_TASK_TIMEOUT_MS): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (pendingTasks.size > 0) {
      const remaining = Math.max(0, deadline - Date.now());
      let timer: number | undefined;
      await Promise.race([
        Promise.allSettled(Array.from(pendingTasks)),
        new Promise<void>((resolve) => {
          timer = window.setTimeout(resolve, remaining);
        }),
      ]);
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    }

    if (Date.now() >= deadline) {
      break;
    }

    // Allow newly mounted/expanded children (e.g. PyodideCell -> CodeBlock) to register tasks.
    await waitFrames(1);

    if (pendingTasks.size === 0) {
      break;
    }
  }
}

export function isPrintingActive(): boolean {
  if (printingState) return true;
  if (typeof document === 'undefined') return false;
  return document.documentElement.getAttribute(PRINT_ATTR) === 'true';
}

export function useIsPrinting(): boolean {
  return useSyncExternalStore(subscribePrinting, getPrintingSnapshot, getServerPrintingSnapshot);
}

export async function triggerModulePrint(pdfTitle?: string): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (isPrintFlowActive) return;

  isPrintFlowActive = true;
  const previousTitle = document.title;
  const cleanTitle = pdfTitle ? sanitizePdfTitle(pdfTitle) : '';

  let cleaned = false;
  let sawBlur = false;
  let fallbackTimer: number | null = null;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    window.removeEventListener('afterprint', handleAfterPrint);
    window.removeEventListener('blur', handleBlur);
    window.removeEventListener('focus', handleFocus);
    setPrintingState(false);
    document.title = previousTitle;
    isPrintFlowActive = false;
  };

  const handleAfterPrint = () => {
    cleanup();
  };

  const handleBlur = () => {
    sawBlur = true;
  };

  const handleFocus = () => {
    if (!sawBlur) return;
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
    }
    fallbackTimer = window.setTimeout(cleanup, 250);
  };

  // Register afterprint before async settle so an early event is never missed.
  window.addEventListener('afterprint', handleAfterPrint, { once: true });

  try {
    if (cleanTitle) {
      document.title = cleanTitle;
    }
    setPrintingState(true);

    if (document.fonts?.ready) {
      await document.fonts.ready.catch(() => undefined);
    }

    await waitFrames(2);
    await waitForPrintTasks(PRINT_TASK_TIMEOUT_MS);
    await waitFrames(1);
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, PRINT_PAINT_SETTLE_MS);
    });

    if (cleaned) return;

    window.addEventListener('blur', handleBlur, { once: true });
    window.addEventListener('focus', handleFocus);
    window.print();

    // Only schedule focus-based cleanup if the window actually blurred during print.
    if (!cleaned && sawBlur && document.hasFocus()) {
      handleFocus();
    }
  } catch {
    cleanup();
  }
}
