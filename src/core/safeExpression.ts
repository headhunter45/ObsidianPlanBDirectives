/**
 * Evaluates `expr` attributes without `eval` or `new Function`.
 *
 * jsep parses the expression into a syntax tree, and this module walks the
 * tree. It understands the part of JavaScript that conditions and inline values
 * use: literals, arrays and objects, variables, property access, calls to the
 * helpers and to common string, number, array and Math methods, arrow functions
 * for array methods, template strings, and the usual operators, including
 * `?:`, `??`, `**` and `?.`. Anything else is reported as an error.
 *
 * Pages that forbid eval in their Content Security Policy, such as Nextcloud 35,
 * can still use expressions, and an expression can only read the state and the
 * helpers it is given, never the page around it.
 */

import jsep from 'jsep';
import jsepArrow from '@jsep-plugin/arrow';
import jsepObject from '@jsep-plugin/object';
import jsepTemplate from '@jsep-plugin/template';

jsep.plugins.register(jsepArrow, jsepObject, jsepTemplate);
jsep.addBinaryOp('**', 11, true);
jsep.addUnaryOp('typeof');

type Node = jsep.Expression & Record<string, any>;

export class ExpressionError extends Error {}

const KEYWORDS: Record<string, unknown> = {
  undefined: undefined,
  NaN: NaN,
  Infinity: Infinity,
};

const cache = new Map<string, Node>();

export function parseExpression(source: string): Node {
  const cached = cache.get(source);
  if (cached) return cached;
  let node: Node;
  try {
    node = jsep(source) as Node;
  } catch (err: any) {
    throw new ExpressionError(err?.description ?? err?.message ?? String(err));
  }
  if (cache.size > 500) cache.clear();
  cache.set(source, node);
  return node;
}

/** Properties that could reach the JavaScript runtime itself. */
const BLOCKED_PROPERTIES = new Set([
  'constructor', 'prototype', '__proto__', '__defineGetter__', '__defineSetter__',
  '__lookupGetter__', '__lookupSetter__', 'call', 'apply', 'bind', 'caller', 'callee', 'arguments',
]);

const STRING_METHODS = new Set([
  'at', 'charAt', 'concat', 'endsWith', 'includes', 'indexOf', 'lastIndexOf', 'localeCompare',
  'padEnd', 'padStart', 'repeat', 'replace', 'replaceAll', 'slice', 'split', 'startsWith',
  'substring', 'toLowerCase', 'toUpperCase', 'toString', 'trim', 'trimEnd', 'trimStart',
]);
const ARRAY_METHODS = new Set([
  'at', 'concat', 'every', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'flat',
  'includes', 'indexOf', 'join', 'lastIndexOf', 'map', 'reduce', 'slice', 'some', 'toString',
]);
const NUMBER_METHODS = new Set(['toFixed', 'toPrecision', 'toString']);

const SAFE_GLOBALS: Record<string, unknown> = Object.freeze({
  Math,
  Number: Object.freeze({
    isFinite: Number.isFinite, isInteger: Number.isInteger, isNaN: Number.isNaN,
    parseFloat: Number.parseFloat, parseInt: Number.parseInt,
    MAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER, MIN_SAFE_INTEGER: Number.MIN_SAFE_INTEGER,
  }),
  String: (value: unknown) => String(value),
  Boolean: (value: unknown) => Boolean(value),
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  Array: Object.freeze({ isArray: Array.isArray }),
  Object: Object.freeze({ keys: Object.keys, values: Object.values, entries: Object.entries }),
  JSON: Object.freeze({ stringify: JSON.stringify }),
});

/** Functions that may be called: the ones given in the scope or the safe globals, and nothing else. */
function callableFunctions(scope: Record<string, unknown>): Set<Function> {
  const allowed = new Set<Function>();
  const collect = (value: unknown, depth: number) => {
    if (typeof value === 'function') {
      allowed.add(value);
    } else if (value && typeof value === 'object' && depth < 2 && !Array.isArray(value)) {
      for (const inner of Object.values(value)) collect(inner, depth + 1);
    }
  };
  for (const value of Object.values(scope)) collect(value, 0);
  for (const value of Object.values(SAFE_GLOBALS)) collect(value, 0);
  for (const name of Object.getOwnPropertyNames(Math)) {
    const fn = (Math as any)[name];
    if (typeof fn === 'function') allowed.add(fn);
  }
  return allowed;
}

class Evaluator {
  private allowed: Set<Function>;

  constructor(private scope: Record<string, unknown>) {
    this.allowed = callableFunctions(scope);
  }

  evaluate(node: Node, locals?: Map<string, unknown>): unknown {
    switch (node.type) {
      case 'Literal':
        return node.value;
      case 'TemplateLiteral': {
        let out = '';
        node.quasis.forEach((quasi: Node, i: number) => {
          out += quasi.value.cooked;
          if (i < node.expressions.length) out += String(this.evaluate(node.expressions[i], locals));
        });
        return out;
      }
      case 'Identifier':
        return this.lookup(node.name, locals);
      case 'ArrayExpression':
        return node.elements.map((item: Node | null) => (item ? this.evaluate(item, locals) : undefined));
      case 'ObjectExpression': {
        const out: Record<string, unknown> = {};
        for (const prop of node.properties as Node[]) {
          if (prop.type !== 'Property') throw new ExpressionError('Only plain properties can be used in an object');
          const key = prop.computed ? String(this.evaluate(prop.key, locals))
            : prop.key.type === 'Identifier' ? prop.key.name : String(prop.key.value);
          if (BLOCKED_PROPERTIES.has(key)) throw new ExpressionError(`"${key}" can't be used here`);
          out[key] = this.evaluate(prop.shorthand ? prop.key : prop.value, locals);
        }
        return out;
      }
      case 'MemberExpression': {
        const object = this.evaluate(node.object, locals);
        if (object === null || object === undefined) {
          if (node.optional) return undefined;
          throw new ExpressionError(`Cannot read "${this.propertyKey(node, locals)}" of ${object}`);
        }
        return this.read(object, this.propertyKey(node, locals));
      }
      case 'CallExpression':
        return this.call(node, locals);
      case 'UnaryExpression': {
        if (node.operator === 'typeof') {
          if (node.argument.type === 'Identifier' && !this.has(node.argument.name, locals)) return 'undefined';
          return typeof this.evaluate(node.argument, locals);
        }
        const value = this.evaluate(node.argument, locals) as any;
        if (node.operator === '!') return !value;
        if (node.operator === '-') return -value;
        if (node.operator === '+') return +value;
        throw new ExpressionError(`Unknown operator "${node.operator}"`);
      }
      case 'BinaryExpression':
        return this.binary(node, locals);
      case 'ConditionalExpression':
        return this.evaluate(node.test, locals)
          ? this.evaluate(node.consequent, locals)
          : this.evaluate(node.alternate, locals);
      case 'ArrowFunctionExpression': {
        const params: string[] = (node.params ?? []).map((param: Node) => {
          if (param.type !== 'Identifier') throw new ExpressionError('Arrow function parameters must be plain names');
          return param.name;
        });
        const fn = (...args: unknown[]) => {
          const inner = new Map(locals ?? []);
          params.forEach((name, i) => inner.set(name, args[i]));
          return this.evaluate(node.body, inner);
        };
        this.allowed.add(fn);
        return fn;
      }
      default:
        throw new ExpressionError(`${describeNode(node)} can't be used in an expression`);
    }
  }

  private has(name: string, locals?: Map<string, unknown>): boolean {
    return (locals?.has(name) ?? false)
      || Object.prototype.hasOwnProperty.call(this.scope, name)
      || Object.prototype.hasOwnProperty.call(SAFE_GLOBALS, name)
      || Object.prototype.hasOwnProperty.call(KEYWORDS, name);
  }

  private lookup(name: string, locals?: Map<string, unknown>): unknown {
    if (locals?.has(name)) return locals.get(name);
    if (Object.prototype.hasOwnProperty.call(this.scope, name)) return this.scope[name];
    if (Object.prototype.hasOwnProperty.call(KEYWORDS, name)) return KEYWORDS[name];
    if (Object.prototype.hasOwnProperty.call(SAFE_GLOBALS, name)) return SAFE_GLOBALS[name];
    throw new ExpressionError(`${name} is not defined`);
  }

  private propertyKey(node: Node, locals?: Map<string, unknown>): string | number {
    const key = node.computed ? this.evaluate(node.property, locals) : node.property.name;
    return typeof key === 'number' ? key : String(key);
  }

  private read(object: unknown, key: string | number): unknown {
    if (typeof key === 'string' && BLOCKED_PROPERTIES.has(key)) {
      throw new ExpressionError(`"${key}" can't be used here`);
    }
    if (typeof object === 'string') {
      if (key === 'length') return object.length;
      if (typeof key === 'number' || /^\d+$/.test(key)) return object[Number(key)];
      if (STRING_METHODS.has(key)) return (String.prototype as any)[key];
      return undefined;
    }
    if (typeof object === 'number') {
      return NUMBER_METHODS.has(String(key)) ? (Number.prototype as any)[key] : undefined;
    }
    if (Array.isArray(object)) {
      if (key === 'length') return object.length;
      if (typeof key === 'number' || /^\d+$/.test(key)) return object[Number(key)];
      if (ARRAY_METHODS.has(key)) return (Array.prototype as any)[key];
      return undefined;
    }
    if (typeof object === 'object' || typeof object === 'function') {
      return Object.prototype.hasOwnProperty.call(object, key) ? (object as any)[key] : undefined;
    }
    return undefined;
  }

  private call(node: Node, locals?: Map<string, unknown>): unknown {
    let thisValue: unknown;
    let fn: unknown;
    const callee = node.callee as Node;
    if (callee.type === 'MemberExpression') {
      thisValue = this.evaluate(callee.object, locals);
      if (thisValue === null || thisValue === undefined) {
        if (callee.optional || node.optional) return undefined;
        throw new ExpressionError(`Cannot read "${this.propertyKey(callee, locals)}" of ${thisValue}`);
      }
      fn = this.read(thisValue, this.propertyKey(callee, locals));
    } else {
      fn = this.evaluate(callee, locals);
    }
    if (fn === null || fn === undefined) {
      if (node.optional) return undefined;
    }
    if (typeof fn !== 'function') throw new ExpressionError('Not a function');
    const isBuiltinMethod = thisValue !== undefined
      && ((String.prototype as any)[fn.name] === fn || (Array.prototype as any)[fn.name] === fn || (Number.prototype as any)[fn.name] === fn);
    if (!isBuiltinMethod && !this.allowed.has(fn)) {
      throw new ExpressionError('This function can\'t be called in an expression');
    }
    const args = (node.arguments as Node[]).map((arg) => this.evaluate(arg, locals));
    if (isBuiltinMethod) {
      // Callbacks given to array methods must come from the expression itself.
      for (const arg of args) {
        if (typeof arg === 'function' && !this.allowed.has(arg)) {
          throw new ExpressionError('This function can\'t be passed in an expression');
        }
      }
    }
    return fn.apply(callee.type === 'MemberExpression' ? thisValue : undefined, args);
  }

  private binary(node: Node, locals?: Map<string, unknown>): unknown {
    const left = this.evaluate(node.left, locals) as any;
    switch (node.operator) {
      case '&&': return left && this.evaluate(node.right, locals);
      case '||': return left || this.evaluate(node.right, locals);
      case '??': return left ?? this.evaluate(node.right, locals);
    }
    const right = this.evaluate(node.right, locals) as any;
    switch (node.operator) {
      // eslint-disable-next-line eqeqeq
      case '==': return left == right;
      // eslint-disable-next-line eqeqeq
      case '!=': return left != right;
      case '===': return left === right;
      case '!==': return left !== right;
      case '<': return left < right;
      case '>': return left > right;
      case '<=': return left <= right;
      case '>=': return left >= right;
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      case '/': return left / right;
      case '%': return left % right;
      case '**': return left ** right;
      default: throw new ExpressionError(`Unknown operator "${node.operator}"`);
    }
  }
}

/**
 * Evaluates an expression against the given names. Throws an ExpressionError,
 * with a message for the reader, when the expression can't be read or run.
 */
export function evaluateSafeExpression(source: string, scope: Record<string, unknown>): unknown {
  return new Evaluator(scope).evaluate(parseExpression(source));
}

function describeNode(node: Node): string {
  switch (node.type) {
    case 'ThisExpression': return '"this"';
    case 'Compound':
    case 'SequenceExpression': return 'More than one expression';
    case 'TaggedTemplateExpression': return 'A tagged template';
    default: return `"${node.type}"`;
  }
}
