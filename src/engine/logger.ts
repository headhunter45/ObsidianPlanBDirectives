/**
 * Centralized safe logger for compilation and evaluation notices.
 * Uses console.info instead of console.error so that normal user-typing syntax
 * errors are caught and surfaced cleanly in the UI rather than falling through
 * to system-level error trackers or triggering uncaught exception monitors.
 */
export function logCompilerNotice(category: string, message: string, details?: any) {
  if (details !== undefined) {
    console.info(`[MDX Preview: ${category}] ${message}`, details);
  } else {
    console.info(`[MDX Preview: ${category}] ${message}`);
  }
}

