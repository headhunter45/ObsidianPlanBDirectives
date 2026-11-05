import React from 'react';
import { DirectiveRegistry } from './types';
import { createDefaultDirectives } from './defaultDirectives';
import { logCompilerNotice } from './logger';

/**
 * Safely evaluates a JavaScript/TypeScript string defining directive handlers
 * and merges them onto the built-in default directives registry.
 */
export function compileDirectivesSource(sourceCode: string): {
  registry: DirectiveRegistry;
  error: string | null;
} {
  const baseRegistry = createDefaultDirectives();

  if (!sourceCode || !sourceCode.trim()) {
    return { registry: baseRegistry, error: null };
  }

  try {
    let cleanCode = sourceCode.trim();

    if (cleanCode.includes('export default')) {
      cleanCode = cleanCode.replace(/export\s+default\s+/, 'return ');
    } else if (cleanCode.includes('module.exports')) {
      cleanCode = `${cleanCode};\nreturn module.exports.default || module.exports;`;
    } else if (!cleanCode.startsWith('return')) {
      cleanCode = `return ${cleanCode}`;
    }

    const moduleStub = { exports: {} as Record<string, any> };
    const factory = new Function('React', 'module', 'exports', cleanCode);
    const result = factory(React, moduleStub, moduleStub.exports);

    if (result && typeof result === 'object') {
      return {
        registry: { ...baseRegistry, ...(result as DirectiveRegistry) },
        error: null,
      };
    }

    const errorMsg = 'Directives source must export an object containing directive handlers.';
    logCompilerNotice('Directives Format Warning', errorMsg);
    return {
      registry: baseRegistry,
      error: errorMsg,
    };
  } catch (err: any) {
    const errorMsg = err?.message || String(err);
    logCompilerNotice('Directives Compile Error', errorMsg);
    return {
      registry: baseRegistry,
      error: errorMsg,
    };
  }
}

