import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCondition, evaluateDynamicExpression } from '../src/core/conditionEngine';
import { evaluateSafeExpression, ExpressionError } from '../src/core/safeExpression';
import type { DocumentState } from '../src/core/types';

const state = {
  variables: {
    n_visits: 2,
    met: true,
    name: 'Karina Svea',
    mood: { value: 'calm', options: ['calm', 'angry'] },
    score: 7,
  },
  arrays: { inventory: ['key', 'lamp'], metCharacters: ['Karina Svea'] },
  data: { town: { name: 'Hollow', population: 120 }, list: [1, 2, 3] },
} as unknown as DocumentState;

const expr = (source: string) => evaluateDynamicExpression(source, state);
const cond = (source: string) => evaluateCondition(source, state);

test('arithmetic, comparison and logic follow JavaScript', () => {
  assert.equal(expr('n_visits * 2'), 4);
  assert.equal(expr('n_visits + 1 === 3'), true);
  assert.equal(expr('2 ** 3 ** 2'), 512);
  assert.equal(expr('-n_visits + +"3"'), 1);
  assert.equal(expr('7 % 4'), 3);
  assert.equal(expr('score >= 7 && !met'), false);
  assert.equal(expr('score > 10 || name'), 'Karina Svea');
  assert.equal(expr('data.nothing ?? "none"'), 'none');
  assert.equal(expr('"2" == 2'), true);
  assert.equal(expr('"2" === 2'), false);
  assert.equal(expr('n_visits > 1 ? "again" : "first"'), 'again');
});

test('variables, enums, arrays and data can be read', () => {
  assert.equal(expr('mood'), 'calm');
  assert.equal(expr('variables.n_visits'), 2);
  assert.equal(expr('arrays.inventory.length'), 2);
  assert.equal(expr('arrays.inventory[1]'), 'lamp');
  assert.equal(expr('data.town.name'), 'Hollow');
  assert.equal(expr('data["town"].population / 10'), 12);
  assert.equal(expr('data.missing?.name'), undefined);
  assert.equal(expr('typeof nothing'), 'undefined');
  assert.equal(expr('typeof n_visits'), 'number');
});

test('the helpers, string, array and Math methods can be called', () => {
  assert.equal(cond('flag("met")'), true);
  assert.equal(expr('num("n_visits") + 1'), 3);
  assert.equal(expr('str("score").padStart(3, "0")'), '007');
  assert.equal(cond('hasItem("lamp")'), true);
  assert.equal(cond('isIn("key", "inventory")'), true);
  assert.equal(cond('arrays.inventory.includes("key")'), true);
  assert.equal(expr('name.toUpperCase().split(" ")[0]'), 'KARINA');
  assert.equal(expr('Math.max(score, 10)'), 10);
  assert.equal(expr('Math.round(2.6)'), 3);
  assert.equal(expr('(score / 3).toFixed(1)'), '2.3');
  assert.equal(expr('arrays.inventory.join(", ")'), 'key, lamp');
});

test('arrow functions work with array methods', () => {
  assert.equal(cond('arrays.inventory.some(item => item === "lamp")'), true);
  assert.deepEqual(expr('data.list.map(n => n * 2)'), [2, 4, 6]);
  assert.equal(expr('data.list.reduce((sum, n) => sum + n, 0)'), 6);
  assert.deepEqual(expr('data.list.filter((n) => n > 1)'), [2, 3]);
});

test('template strings, array and object literals', () => {
  assert.equal(expr('`${name} has visited ${n_visits} times`'), 'Karina Svea has visited 2 times');
  assert.deepEqual(expr('[1, n_visits]'), [1, 2]);
  assert.equal(expr('({ a: 1, b: score }).b'), 7);
});

test('plain variable names and built-in checks still work', () => {
  assert.equal(cond('met'), true);
  assert.equal(evaluateCondition({ expr: 'n_visits > 1' }, state), true);
  assert.equal(evaluateCondition({ expr: 'hasMetCharacter', value: 'Karina Svea' }, state), true);
});

test('errors are reported, not thrown', () => {
  assert.equal(expr('nope + 1'), '[Expr Error: nope + 1]');
  assert.equal(expr('1 +'), '[Expr Error: 1 +]');
  assert.equal(cond('nope'), false);
});

test('expressions cannot reach the page or the JavaScript runtime', () => {
  const blocked = [
    'window',
    'globalThis',
    'document.cookie',
    'fetch("/x")',
    'eval("1")',
    'Function("return 1")',
    'name.constructor',
    'name.constructor.constructor("return this")()',
    'arrays.constructor',
    'data.__proto__',
    'flag.call(null, "met")',
    'flag.constructor("return this")',
    '[].map.constructor',
    'Math.max.apply(null, [1])',
    'this',
    'a = 1',
    'n_visits = 5',
    '({ __proto__: 1 })',
    'Object.keys.constructor',
    'Object.assign({}, data)',
    'JSON.parse("{}")',
    'arrays.inventory.push("x")',
  ];
  for (const source of blocked) {
    assert.throws(() => evaluateSafeExpression(source, { flag: () => true, name: 'x', arrays: {}, data: {}, n_visits: 1 }), ExpressionError, source);
  }
  assert.equal(state.variables.n_visits, 2);
});
