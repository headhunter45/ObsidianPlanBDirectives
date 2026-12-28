import { CompilerLogEntry } from './types';

type LogListener = (entry: CompilerLogEntry) => void;

const listeners: Set<LogListener> = new Set();
const recentLogs: CompilerLogEntry[] = [];
const MAX_LOGS = 100;

/**
 * Centralized safe logger for compilation, condition conflicts, and style validation notices.
 * Uses console.info instead of console.error so that user-typing syntax notices and warnings
 * are surfaced cleanly rather than triggering system-level uncaught exception monitors.
 */
export function logCompilerNotice(category: string, message: string, details?: any): void {
  const entry: CompilerLogEntry = {
    timestamp: Date.now(),
    category,
    message,
    details,
  };

  recentLogs.push(entry);
  if (recentLogs.length > MAX_LOGS) {
    recentLogs.shift();
  }

  // Notices are for debugging, so they go to the console's verbose level, hidden by default.
  if (typeof console !== 'undefined' && typeof console.debug === 'function') {
    if (details !== undefined) {
      console.debug(`[MDX Preview: ${category}] ${message}`, details);
    } else {
      console.debug(`[MDX Preview: ${category}] ${message}`);
    }
  }

  listeners.forEach((fn) => {
    try {
      fn(entry);
    } catch {
      // A failing listener must not stop the others.
    }
  });
}

export function getRecentCompilerLogs(): CompilerLogEntry[] {
  return [...recentLogs];
}

export function clearCompilerLogs(): void {
  recentLogs.length = 0;
}

export function subscribeCompilerLogs(listener: LogListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

