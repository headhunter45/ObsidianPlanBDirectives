import { ConditionSpec, DocumentState, ScalarValue } from './types';
import { isEnumVariable, resolveScalarValue } from './stateParser';
import { logCompilerNotice } from './logger';

export const LEFT_OPERAND_PRECEDENCE = ['var', 'value', 'flag'] as const;

export const OPERATOR_PRECEDENCE = [
  'is',
  'isNot',
  'isTrue',
  'isFalse',
  'comesBefore',
  'isLessThan',
  'isLessOrEquals',
  'isLesOrEquals',
  'comesAfter',
  'isGreaterThan',
  'isGreater',
  'isGreaterOrEquals',
  'isIn',
  'isInArray',
  'isNotIn',
  'isValid',
  'isNotValid',
  'isInValid',
] as const;

type LeftOperandKey = (typeof LEFT_OPERAND_PRECEDENCE)[number];
type OperatorKey = (typeof OPERATOR_PRECEDENCE)[number];

function isNumericString(str: string): boolean {
  if (typeof str !== 'string') return false;
  const trimmed = str.trim();
  if (trimmed === '') return false;
  return !Number.isNaN(Number(trimmed));
}

function coerceOperands(
  left: ScalarValue | undefined,
  rawRight: any,
  leftIsFromLiteralAttribute: boolean
): { leftVal: any; rightVal: any } {
  if (left === undefined) {
    return { leftVal: undefined, rightVal: rawRight };
  }

  if (typeof left === 'number') {
    if (typeof rawRight === 'number') {
      return { leftVal: left, rightVal: rawRight };
    }
    if (typeof rawRight === 'string' && isNumericString(rawRight)) {
      return { leftVal: left, rightVal: Number(rawRight.trim()) };
    }
    return { leftVal: left, rightVal: rawRight };
  }

  if (typeof left === 'boolean') {
    if (typeof rawRight === 'boolean') {
      return { leftVal: left, rightVal: rawRight };
    }
    if (rawRight === 'true') return { leftVal: left, rightVal: true };
    if (rawRight === 'false') return { leftVal: left, rightVal: false };
    return { leftVal: left, rightVal: rawRight };
  }

  // left is string
  if (
    leftIsFromLiteralAttribute &&
    isNumericString(left) &&
    typeof rawRight === 'string' &&
    isNumericString(rawRight)
  ) {
    return { leftVal: Number(left.trim()), rightVal: Number(rawRight.trim()) };
  }

  return { leftVal: left, rightVal: rawRight !== undefined ? String(rawRight) : '' };
}

function evaluateBuiltinExpr(
  exprName: string,
  rawParam: any,
  state: DocumentState
): boolean | null {
  const paramStr = rawParam !== undefined && rawParam !== null ? String(rawParam) : '';
  const paramNum = Number(paramStr);
  const juryHealth = Number(
    resolveScalarValue(state.variables.jury_health ?? state.variables.juryHealth) ?? 0
  );
  const scoreVal = Number(resolveScalarValue(state.variables.score) ?? 0);
  const currentSceneVal = String(
    resolveScalarValue(state.variables.current_scene ?? state.variables.currentScene) ?? ''
  );

  switch (exprName) {
    case 'isWinning':
    case 'is_winning':
      return juryHealth >= 1;
    case 'isLosing':
    case 'is_losing':
      return juryHealth <= -1;
    case 'isJuryHung':
    case 'is_jury_hung':
      return juryHealth > -1 && juryHealth < 1;
    case 'isScoreAbove':
    case 'is_score_above':
      return scoreVal > (Number.isNaN(paramNum) ? 0 : paramNum);
    case 'isScoreBelow':
    case 'is_score_below':
      return scoreVal < (Number.isNaN(paramNum) ? 0 : paramNum);
    case 'isScoreEqual':
    case 'is_score_equal':
      return scoreVal === (Number.isNaN(paramNum) ? 0 : paramNum);
    case 'isCurrentScene':
    case 'is_current_scene':
      return currentSceneVal === paramStr;
    case 'hasVisitedScene':
    case 'has_visited_scene': {
      const scenes = state.arrays.visited_scenes || state.arrays.visitedScenes || [];
      return scenes.includes(paramStr);
    }
    case 'hasInventoryItem':
    case 'has_inventory_item':
    case 'hasItem':
    case 'has_item': {
      const inv = state.arrays.inventory || state.arrays.items || [];
      return inv.includes(paramStr);
    }
    case 'hasHadConversation':
    case 'has_had_conversation': {
      const convs =
        state.arrays.completed_conversations ||
        state.arrays.completedConversations ||
        state.arrays.conversations ||
        [];
      return convs.includes(paramStr);
    }
    case 'hasMetCharacter':
    case 'has_met_character':
    case 'hasMet':
    case 'has_met': {
      const chars = state.arrays.met_characters || state.arrays.metCharacters || [];
      return chars.includes(paramStr);
    }
    case 'willTestify':
    case 'will_testify': {
      const witnesses = state.arrays.will_testify || state.arrays.willTestify || [];
      return witnesses.includes(paramStr);
    }
    case 'hasCompletedRoute':
    case 'has_completed_route': {
      const routes = state.arrays.completed_routes || state.arrays.completedRoutes || [];
      return routes.includes(paramStr);
    }
    default:
      return null;
  }
}

/**
 * Evaluates declarative directive attributes (or a condition spec object)
 * with deterministic conflict resolution and warning logging.
 */
export function evaluateDeclarativeAttrs(
  attrs: Record<string, any>,
  state: DocumentState,
  directiveName = 'if'
): boolean {
  if (!attrs || typeof attrs !== 'object') {
    return true;
  }

  if ('expr' in attrs && typeof attrs.expr === 'string') {
    const exprName = attrs.expr.trim();
    const rawParam =
      attrs.var ?? attrs.value ?? attrs.flag ?? attrs.item ?? attrs.scene ?? attrs.character;
    const builtinResult = evaluateBuiltinExpr(exprName, rawParam, state);
    const baseBool =
      builtinResult !== null ? builtinResult : evaluateConditionString(exprName, state);

    if ('isTrue' in attrs && attrs.isTrue !== undefined) {
      const expected = attrs.isTrue === false || attrs.isTrue === 'false' ? false : true;
      return baseBool === expected;
    }
    if ('isFalse' in attrs && attrs.isFalse !== undefined) {
      const expected = attrs.isFalse === false || attrs.isFalse === 'false' ? true : false;
      return baseBool === expected;
    }
    if ('is' in attrs && attrs.is !== undefined) {
      const expected = attrs.is === true || attrs.is === 'true';
      return baseBool === expected;
    }
    if ('isNot' in attrs && attrs.isNot !== undefined) {
      const unexpected = attrs.isNot === true || attrs.isNot === 'true';
      return baseBool !== unexpected;
    }
    return baseBool;
  }

  // If legacy/explicit `cond` expression string is provided and no declarative operand is set
  const presentLeftKeys = LEFT_OPERAND_PRECEDENCE.filter((k) => k in attrs && attrs[k] !== undefined);
  const presentOpKeys = OPERATOR_PRECEDENCE.filter((k) => k in attrs && attrs[k] !== undefined);

  if (presentLeftKeys.length === 0 && 'cond' in attrs && typeof attrs.cond === 'string') {
    return evaluateConditionString(attrs.cond, state);
  }

  if (presentLeftKeys.length === 0) {
    // Support legacy shortcuts if present
    if ('item' in attrs && typeof attrs.item === 'string') {
      const inv = state.arrays.inventory || state.arrays.items || [];
      return inv.includes(attrs.item);
    }
    if ('character' in attrs && typeof attrs.character === 'string') {
      const chars = state.arrays.metCharacters || [];
      return chars.includes(attrs.character);
    }
    if ('scene' in attrs && typeof attrs.scene === 'string') {
      const scenes = state.arrays.visitedScenes || [];
      return (
        resolveScalarValue(state.variables.currentScene) === attrs.scene ||
        scenes.includes(attrs.scene)
      );
    }
    if (presentOpKeys.length > 0) {
      logCompilerNotice(
        'Condition Warning',
        `Missing condition base (expected flag, var, value, or expr) in :${directiveName}.`
      );
    }
    return true;
  }

  // 1. Resolve Left Operand with Deterministic Precedence
  const selectedLeftKey: LeftOperandKey = presentLeftKeys[0];
  if (presentLeftKeys.length > 1) {
    const ignored = presentLeftKeys.slice(1).join(', ');
    logCompilerNotice(
      'Condition Warning',
      `Multiple left operands specified in :${directiveName} (found: ${presentLeftKeys.join(
        ', '
      )}). Using '${selectedLeftKey}="${attrs[selectedLeftKey]}"' and ignoring '${ignored}'.`
    );
  }

  // 2. Resolve Operator with Deterministic Precedence
  const selectedOpKey: OperatorKey | undefined = presentOpKeys[0];
  if (presentOpKeys.length > 1) {
    const ignored = presentOpKeys.slice(1).join(', ');
    logCompilerNotice(
      'Condition Warning',
      `Conflicting operators specified in :${directiveName} (found: ${presentOpKeys.join(
        ', '
      )}). Using '${selectedOpKey}="${attrs[selectedOpKey!]}"' and ignoring '${ignored}'.`
    );
  }

  // Handle `flag` operand
  if (selectedLeftKey === 'flag') {
    const flagName = String(attrs.flag);
    const rawFlagVal = state.variables[flagName];
    const resolved = resolveScalarValue(rawFlagVal);
    return Boolean(resolved);
  }

  // Resolve `var` or `value`
  const leftIsLiteral = selectedLeftKey === 'value';
  const rawLeft = leftIsLiteral ? attrs.value : state.variables[String(attrs.var)];
  const scalarLeft = resolveScalarValue(rawLeft);

  // If no operator is provided, evaluate truthiness of the left operand
  if (!selectedOpKey) {
    return Boolean(scalarLeft);
  }

  const rawRight = attrs[selectedOpKey];

  // Handle validity checks (`isValid`, `isNotValid`, `isInValid`)
  if (
    selectedOpKey === 'isValid' ||
    selectedOpKey === 'isNotValid' ||
    selectedOpKey === 'isInValid'
  ) {
    const negate = selectedOpKey === 'isNotValid' || selectedOpKey === 'isInValid';
    const typeSpec =
      rawRight === '' || rawRight === undefined || rawRight === true || rawRight === 'true'
        ? 'enum'
        : String(rawRight).toLowerCase().trim();

    let isValidResult = false;
    switch (typeSpec) {
      case 'enum':
        if (isEnumVariable(rawLeft)) {
          isValidResult = rawLeft.options.includes(rawLeft.value);
        } else {
          isValidResult = false;
        }
        break;
      case 'boolean':
        if (typeof scalarLeft === 'boolean') {
          isValidResult = true;
        } else if (leftIsLiteral && (scalarLeft === 'true' || scalarLeft === 'false')) {
          isValidResult = true;
        }
        break;
      case 'number':
        if (typeof scalarLeft === 'number' && !Number.isNaN(scalarLeft)) {
          isValidResult = true;
        } else if (leftIsLiteral && typeof scalarLeft === 'string' && isNumericString(scalarLeft)) {
          isValidResult = true;
        }
        break;
      case 'string':
        isValidResult = typeof scalarLeft === 'string';
        break;
      default:
        logCompilerNotice(
          'Condition Warning',
          `Unknown type '${typeSpec}' passed to ${selectedOpKey}. Expected one of: enum, boolean, number, string.`
        );
        isValidResult = false;
        break;
    }

    return negate ? !isValidResult : isValidResult;
  }

  // Handle array membership checks (`isIn`, `isInArray`, `isNotIn`)
  if (selectedOpKey === 'isIn' || selectedOpKey === 'isInArray' || selectedOpKey === 'isNotIn') {
    const negate = selectedOpKey === 'isNotIn';
    const arrayName = String(rawRight);
    const targetArray = state.arrays[arrayName];

    if (!Array.isArray(targetArray)) {
      return negate ? true : false;
    }

    const found = targetArray.some((item) => {
      const { leftVal, rightVal } = coerceOperands(scalarLeft, item, leftIsLiteral);
      return leftVal === rightVal;
    });

    return negate ? !found : found;
  }

  // Handle boolean alias operators (`isTrue`, `isFalse`)
  if (selectedOpKey === 'isTrue' || selectedOpKey === 'isFalse') {
    const expectedBool =
      selectedOpKey === 'isTrue'
        ? rawRight === false || rawRight === 'false'
          ? false
          : true
        : rawRight === false || rawRight === 'false'
        ? true
        : false;
    const { leftVal, rightVal } = coerceOperands(scalarLeft, expectedBool, leftIsLiteral);
    if (leftVal === undefined) {
      return false;
    }
    return leftVal === rightVal;
  }

  // Handle equality and relational operators
  const { leftVal, rightVal } = coerceOperands(scalarLeft, rawRight, leftIsLiteral);
  if (leftVal === undefined) {
    return selectedOpKey === 'isNot';
  }

  switch (selectedOpKey) {
    case 'is':
      return leftVal === rightVal;
    case 'isNot':
      return leftVal !== rightVal;
    case 'comesBefore':
    case 'isLessThan':
      return leftVal < rightVal;
    case 'isLessOrEquals':
    case 'isLesOrEquals':
      return leftVal <= rightVal;
    case 'comesAfter':
    case 'isGreaterThan':
    case 'isGreater':
      return leftVal > rightVal;
    case 'isGreaterOrEquals':
      return leftVal >= rightVal;
    default:
      return false;
  }
}

function buildEvaluationScope(state: DocumentState): Record<string, any> {
  const flatVars: Record<string, any> = {};
  for (const [key, val] of Object.entries(state.variables)) {
    flatVars[key] = resolveScalarValue(val);
  }

  const variablesWithArrays = {
    ...flatVars,
    arrays: state.arrays,
  };

  return {
    data: state.data,
    variables: variablesWithArrays,
    arrays: state.arrays,
    flag: (id: string) => Boolean(resolveScalarValue(state.variables[id])),
    getVar: (id: string) => resolveScalarValue(state.variables[id]),
    num: (id: string) => {
      const v = resolveScalarValue(state.variables[id]);
      return typeof v === 'number' ? v : Number(v) || 0;
    },
    str: (id: string) => {
      const v = resolveScalarValue(state.variables[id]);
      return v !== undefined ? String(v) : '';
    },
    isIn: (val: ScalarValue, arrayName: string) => {
      const arr = state.arrays[arrayName];
      return Array.isArray(arr) ? arr.includes(val) : false;
    },
    hasItem: (itemId: string) => {
      const arr = state.arrays.inventory || state.arrays.items || [];
      return arr.includes(itemId);
    },
    hasMet: (charId: string) => {
      const arr = state.arrays.metCharacters || [];
      return arr.includes(charId);
    },
    ...flatVars,
  };
}

/**
 * Evaluates a condition specification (either declarative attribute map or JS expression string).
 */
export function evaluateCondition(expr: ConditionSpec, state: DocumentState): boolean {
  if (typeof expr === 'object' && expr !== null) {
    return evaluateDeclarativeAttrs(expr, state);
  }
  return evaluateConditionString(String(expr), state);
}

/**
 * Evaluates a condition string expression against DocumentState.
 */
export function evaluateConditionString(expression: string, state: DocumentState): boolean {
  if (!expression || typeof expression !== 'string' || !expression.trim()) {
    return true;
  }

  const trimmed = expression.trim();

  if (trimmed in state.variables) {
    return Boolean(resolveScalarValue(state.variables[trimmed]));
  }

  try {
    const scope = buildEvaluationScope(state);
    const fn = new Function(...Object.keys(scope), `return Boolean(${trimmed});`);
    return Boolean(fn(...Object.values(scope)));
  } catch (err: any) {
    logCompilerNotice('Condition Evaluation Notice', `"${trimmed}": ${err?.message || err}`);
    return false;
  }
}

/**
 * Evaluates any dynamic expression string (returning scalar, object, or calculated value) against DocumentState.
 */
export function evaluateDynamicExpression(expression: string, state: DocumentState): any {
  if (!expression || typeof expression !== 'string') return '';
  const trimmed = expression.trim();

  if (trimmed in state.variables) {
    return resolveScalarValue(state.variables[trimmed]);
  }

  try {
    const scope = buildEvaluationScope(state);
    const fn = new Function(...Object.keys(scope), `return (${trimmed});`);
    const res = fn(...Object.values(scope));
    if (isEnumVariable(res)) {
      return res.value;
    }
    return res;
  } catch (err: any) {
    logCompilerNotice('Dynamic Expression Notice', `"${trimmed}": ${err?.message || err}`);
    return `[Expr Error: ${trimmed}]`;
  }
}

