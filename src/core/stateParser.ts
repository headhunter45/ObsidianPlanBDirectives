import yaml from 'yaml';
import { DocumentState, EnumVariable, ScalarValue, VariableValue } from './types';
import { logCompilerNotice } from './logger';

export const DEFAULT_DOCUMENT_STATE: DocumentState = {
  data: {
    my_custom_object: {
      top_folder: {
        sub_folder: {
          a_flag: true,
          a_number: 7,
          an_array: [false, 'two', 3],
          a_sub_object: {
            first_key: 9,
            second_key: 10,
          },
          a_string: 'blah blah blah',
        },
        a_string_value: 'hello world',
      },
      empty_folder: null,
    },
  },
  variables: {
    f_handoff_done: true,
    f_knows_secret_a: true,
    f_knows_secret_b: true,
    f_knows_secret_c: true,
    f_karina_revealed: true,
    f_karina_decides: true,
    f_karina_refuses: true,
    n_times_talked_to_bubba: 2,
    s_firm_name: 'The Big Legal Law Offices',
    s_posture: {
      value: 'honest',
      options: ['honest', 'cheap'],
    },
  },
  arrays: {
    metCharacters: ['Karina Svea', 'Sean Gaye', 'Ben Dover'],
    visitedScenes: ["Toby's Office", 'Big Legal Lobby', 'Court Hall', 'Court Room'],
  },
};

export function isEnumVariable(val: unknown): val is EnumVariable {
  return (
    typeof val === 'object' &&
    val !== null &&
    !Array.isArray(val) &&
    'value' in val &&
    'options' in val &&
    Array.isArray((val as EnumVariable).options)
  );
}

export function resolveScalarValue(val: unknown): ScalarValue | undefined {
  if (isEnumVariable(val)) {
    return val.value;
  }
  if (typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') {
    return val;
  }
  return undefined;
}

export function cloneDocumentState(state: DocumentState): DocumentState {
  return JSON.parse(JSON.stringify(state));
}

function mergeChangedKeys<T>(
  saved: Record<string, T>,
  nextSaved: Record<string, T>,
  live: Record<string, T>,
  alwaysApply: string[] = []
): Record<string, T> {
  const merged = { ...live };
  for (const key of new Set([...Object.keys(saved), ...Object.keys(nextSaved)])) {
    const changed = JSON.stringify(saved[key]) !== JSON.stringify(nextSaved[key]);
    if (!changed && !alwaysApply.includes(key)) continue;
    if (key in nextSaved) {
      merged[key] = nextSaved[key];
    } else {
      delete merged[key];
    }
  }
  return merged;
}

/**
 * Applies the difference between two saved states to the live state, so that saving a change
 * shows up immediately without discarding unrelated live edits.
 */
export function mergeSavedChangesIntoLive(
  saved: DocumentState,
  nextSaved: DocumentState,
  live: DocumentState,
  changedVariables: string[] = []
): DocumentState {
  return cloneDocumentState({
    data: mergeChangedKeys(saved.data, nextSaved.data, live.data),
    variables: mergeChangedKeys(
      saved.variables,
      nextSaved.variables,
      live.variables,
      changedVariables
    ),
    arrays: mergeChangedKeys(saved.arrays, nextSaved.arrays, live.arrays),
  });
}

/**
 * Extracts and normalizes DocumentState from parsed YAML frontmatter.
 * Supports arrays nested under either `state.variables.arrays` or `state.arrays`.
 */
export function extractStateFromFrontmatter(
  frontmatter: Record<string, any> | null | undefined,
  rootKey = 'state'
): DocumentState {
  if (!frontmatter || typeof frontmatter !== 'object') {
    return { data: {}, variables: {}, arrays: {} };
  }

  let rawState = frontmatter[rootKey];
  if (!rawState || typeof rawState !== 'object') {
    if (frontmatter.state && typeof frontmatter.state === 'object') {
      rawState = frontmatter.state;
    } else if (
      (frontmatter.variables && typeof frontmatter.variables === 'object') ||
      (frontmatter.arrays && typeof frontmatter.arrays === 'object') ||
      (frontmatter.data && typeof frontmatter.data === 'object')
    ) {
      rawState = frontmatter;
    } else {
      return { data: {}, variables: {}, arrays: {} };
    }
  }

  const data: Record<string, any> =
    rawState.data && typeof rawState.data === 'object' && !Array.isArray(rawState.data)
      ? JSON.parse(JSON.stringify(rawState.data))
      : {};

  const variables: Record<string, VariableValue> = {};
  const arrays: Record<string, ScalarValue[]> = {};

  const rawVariables =
    rawState.variables && typeof rawState.variables === 'object' && !Array.isArray(rawState.variables)
      ? rawState.variables
      : {};

  for (const [key, val] of Object.entries(rawVariables)) {
    if (key === 'arrays' && val && typeof val === 'object' && !Array.isArray(val)) {
      for (const [arrKey, arrVal] of Object.entries(val as Record<string, any>)) {
        if (Array.isArray(arrVal)) {
          arrays[arrKey] = arrVal
            .map((item) => resolveScalarValue(item))
            .filter((item): item is ScalarValue => item !== undefined);
        }
      }
      continue;
    }

    if (Array.isArray(val)) {
      arrays[key] = val
        .map((item) => resolveScalarValue(item))
        .filter((item): item is ScalarValue => item !== undefined);
      continue;
    }

    if (isEnumVariable(val)) {
      const opts = Array.isArray(val.options) ? [...val.options] : [];
      const safeVal =
        val.value !== null && val.value !== undefined ? val.value : (opts[0] ?? '');
      variables[key] = {
        value: safeVal,
        options: opts,
      };
    } else if (typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') {
      variables[key] = val;
    } else if (val !== null && val !== undefined) {
      variables[key] = String(val);
    }
  }

  // Also support top-level `state.arrays` if present
  if (rawState.arrays && typeof rawState.arrays === 'object' && !Array.isArray(rawState.arrays)) {
    for (const [arrKey, arrVal] of Object.entries(rawState.arrays as Record<string, any>)) {
      if (Array.isArray(arrVal)) {
        arrays[arrKey] = arrVal
          .map((item) => resolveScalarValue(item))
          .filter((item): item is ScalarValue => item !== undefined);
      }
    }
  }

  return { data, variables, arrays };
}

/**
 * Converts a DocumentState back into the canonical YAML structure under `state:`.
 */
export function stateToRawYamlObject(state: DocumentState): Record<string, any> {
  const variablesOut: Record<string, any> = {};
  for (const [k, v] of Object.entries(state.variables)) {
    if (isEnumVariable(v)) {
      variablesOut[k] = {
        value: v.value,
        options: [...v.options],
      };
    } else {
      variablesOut[k] = v;
    }
  }

  if (Object.keys(state.arrays).length > 0) {
    variablesOut.arrays = { ...state.arrays };
  }

  return {
    data: state.data,
    variables: variablesOut,
  };
}

/**
 * Updates the YAML frontmatter in a raw markdown document with the given DocumentState.
 */
export function updateMarkdownFrontmatterState(
  markdown: string,
  newState: DocumentState,
  rootKey = 'state'
): string {
  const normalized = String(markdown || '').replace(/\r\n?|\u2028|\u2029/g, '\n');
  const fmRegex = /^(?:\uFEFF)?(?:\s*\n)*---\s*\n([\s\S]*?)\n(?:---|\.\.\.)\s*(\n|$)/;
  const match = normalized.match(fmRegex);

  let parsedFm: Record<string, any> = {};
  let body = normalized;

  if (match) {
    try {
      parsedFm = yaml.parse(match[1]) || {};
    } catch (err: any) {
      logCompilerNotice('YAML Frontmatter Parse Warning', err?.message || String(err));
      parsedFm = {};
    }
    body = normalized.slice(match[0].length);
  }

  parsedFm[rootKey] = stateToRawYamlObject(newState);

  const yamlStr = yaml.stringify(parsedFm, { indent: 2 }).trimEnd();
  return `---\n${yamlStr}\n---\n${body.startsWith('\n') ? body : '\n' + body}`;
}
