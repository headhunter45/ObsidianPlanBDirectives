import { GameStateData, LogicalExpression, NumericExpression, StringExpression } from '../types/gameState';
import { logCompilerNotice } from './logger';

export const DEFAULT_GAME_STATE: GameStateData = {
  flags: {
    isTrialActive: true,
    isWitnessHostile: true,
    hasContradictionDiscovered: false,
    hasPresentedBadge: false,
    guiltyVerdictPending: true,
    canObject: true,
  },
  numbers: {
    penaltyCount: 3,
    maxPenalties: 5,
    testimonyIndex: 1,
    turnCount: 4,
    logicConfidence: 65,
  },
  strings: {
    currentScene: 'District Courtroom No. 4',
    leadAttorney: 'Phoenix Wright',
    prosecutor: 'Miles Edgeworth',
    witnessName: 'Frank Sahwit',
    presidingJudge: 'The Judge',
  },
  inventory: [
    'AttorneyBadge',
    'AutopsyReport',
    'BlackoutRecord',
    'FloorPlan',
    'GlassShard',
  ],
  metCharacters: [
    'Phoenix Wright',
    'Mia Fey',
    'Miles Edgeworth',
    'Frank Sahwit',
    'The Judge',
  ],
  currentScene: 'District Courtroom No. 4',
};

/**
 * Evaluates a condition string or expression against the current GameStateData.
 * Example expressions:
 * - flag("isTrialActive")
 * - hasItem("AttorneyBadge")
 * - hasMet("Miles Edgeworth")
 * - currentScene === "District Courtroom No. 4"
 * - penaltyCount > 1 && !flag("hasContradictionDiscovered")
 * - num("logicConfidence") >= 50
 */
export function evaluateConditionString(expression: string, state: GameStateData): boolean {
  if (!expression || typeof expression !== 'string' || !expression.trim()) {
    return true;
  }

  const trimmed = expression.trim();

  // Quick direct key shortcuts
  if (state.flags.hasOwnProperty(trimmed)) {
    return Boolean(state.flags[trimmed]);
  }

  try {
    const scope = {
      flag: (id: string) => Boolean(state.flags[id]),
      num: (id: string) => (state.numbers[id] !== undefined ? state.numbers[id] : 0),
      str: (id: string) => (state.strings[id] !== undefined ? state.strings[id] : ''),
      hasItem: (itemId: string) => state.inventory.includes(itemId),
      hasMet: (charId: string) => state.metCharacters.includes(charId),
      isScene: (sceneId: string) => state.currentScene === sceneId,
      currentScene: state.currentScene,
      flags: state.flags,
      numbers: state.numbers,
      strings: state.strings,
      inventory: state.inventory,
      metCharacters: state.metCharacters,
      // expose numbers and flags directly as variables for ergonomic authoring
      ...state.flags,
      ...state.numbers,
    };

    // Safe scoped function evaluation
    const fn = new Function(...Object.keys(scope), `return Boolean(${trimmed});`);
    return Boolean(fn(...Object.values(scope)));
  } catch (err: any) {
    logCompilerNotice('Condition Evaluation Notice', `"${trimmed}": ${err?.message || err}`);
    return false;
  }
}

/**
 * Evaluates any dynamic expression string (numeric, string, or boolean) against GameState.
 */
export function evaluateDynamicExpression(expression: string, state: GameStateData): any {
  if (!expression || typeof expression !== 'string') return '';
  const trimmed = expression.trim();

  // Check direct lookups
  if (trimmed in state.flags) return state.flags[trimmed];
  if (trimmed in state.numbers) return state.numbers[trimmed];
  if (trimmed in state.strings) return state.strings[trimmed];
  if (trimmed === 'currentScene') return state.currentScene;

  try {
    const scope = {
      flag: (id: string) => Boolean(state.flags[id]),
      num: (id: string) => (state.numbers[id] !== undefined ? state.numbers[id] : 0),
      str: (id: string) => (state.strings[id] !== undefined ? state.strings[id] : ''),
      hasItem: (itemId: string) => state.inventory.includes(itemId),
      hasMet: (charId: string) => state.metCharacters.includes(charId),
      currentScene: state.currentScene,
      flags: state.flags,
      numbers: state.numbers,
      strings: state.strings,
      inventory: state.inventory,
      metCharacters: state.metCharacters,
      ...state.flags,
      ...state.numbers,
      ...state.strings,
    };

    const fn = new Function(...Object.keys(scope), `return (${trimmed});`);
    return fn(...Object.values(scope));
  } catch (err: any) {
    logCompilerNotice('Dynamic Expression Notice', `"${trimmed}": ${err?.message || err}`);
    return `[Expr Error: ${trimmed}]`;
  }
}

/**
 * Evaluates AST-based Logical Expression
 */
export function evaluateLogicalExpression(expr: LogicalExpression, state: GameStateData): boolean {
  switch (expr.type) {
    case 'literal':
      return expr.value;
    case 'flag':
      return Boolean(state.flags[expr.id]);
    case 'hasItem':
      return state.inventory.includes(expr.itemId);
    case 'hasMet':
      return state.metCharacters.includes(expr.characterId);
    case 'isCurrentScene':
      return state.currentScene === expr.sceneId;
    case 'not':
      return !evaluateLogicalExpression(expr.expression, state);
    case 'and':
      return expr.expressions.every((e) => evaluateLogicalExpression(e, state));
    case 'or':
      return expr.expressions.some((e) => evaluateLogicalExpression(e, state));
    case 'compareNumbers': {
      const left = evaluateNumericExpression(expr.left, state);
      const right = evaluateNumericExpression(expr.right, state);
      switch (expr.op) {
        case '==': return left === right;
        case '!=': return left !== right;
        case '>': return left > right;
        case '<': return left < right;
        case '>=': return left >= right;
        case '<=': return left <= right;
      }
      break;
    }
    case 'compareStrings': {
      const left = evaluateStringExpression(expr.left, state);
      const right = evaluateStringExpression(expr.right, state);
      switch (expr.op) {
        case '==': return left === right;
        case '!=': return left !== right;
      }
      break;
    }
  }
  return false;
}

export function evaluateNumericExpression(expr: NumericExpression, state: GameStateData): number {
  switch (expr.type) {
    case 'literal':
      return expr.value;
    case 'variable':
      return state.numbers[expr.id] ?? 0;
    case 'binary': {
      const left = evaluateNumericExpression(expr.left, state);
      const right = evaluateNumericExpression(expr.right, state);
      switch (expr.op) {
        case '+': return left + right;
        case '-': return left - right;
        case '*': return left * right;
        case '/': return right !== 0 ? left / right : 0;
        case '%': return right !== 0 ? left % right : 0;
      }
    }
  }
  return 0;
}

export function evaluateStringExpression(expr: StringExpression, state: GameStateData): string {
  switch (expr.type) {
    case 'literal':
      return expr.value;
    case 'variable':
      return state.strings[expr.id] ?? '';
    case 'concat':
      return expr.expressions.map((e) => evaluateStringExpression(e, state)).join('');
  }
  return '';
}

