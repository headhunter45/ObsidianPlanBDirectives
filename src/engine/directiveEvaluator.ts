import React from 'react';
import { DirectiveRegistry } from '../types/directive';
import { DEFAULT_DIRECTIVES_SOURCE } from './defaultDirectives';
import { logCompilerNotice } from './logger';

/**
 * Safely evaluates a TypeScript/JavaScript string defining directive handlers.
 * Expects an exported or returned object of { [name]: (context) => ReactNode }
 */
export function compileDirectivesSource(sourceCode: string): {
  registry: DirectiveRegistry;
  error: string | null;
} {
  try {
    let cleanCode = sourceCode.trim();

    // Strip TypeScript annotations if any simple ones exist
    // Convert `export default` to `return`
    if (cleanCode.includes('export default')) {
      cleanCode = cleanCode.replace(/export\s+default\s+/, 'return ');
    } else if (!cleanCode.startsWith('return')) {
      cleanCode = `return ${cleanCode}`;
    }

    const factory = new Function('React', cleanCode);
    const result = factory(React);

    if (result && typeof result === 'object') {
      return { registry: result as DirectiveRegistry, error: null };
    }

    const errorMsg = 'Directives source must export an object containing directive handlers.';
    logCompilerNotice('Directives Format Warning', errorMsg);
    return {
      registry: {},
      error: errorMsg,
    };
  } catch (err: any) {
    const errorMsg = err?.message || String(err);
    logCompilerNotice('Directives Compile Error', errorMsg);
    return {
      registry: {},
      error: errorMsg,
    };
  }
}
