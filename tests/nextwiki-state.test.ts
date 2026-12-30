import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyStateUpdate, hasState, statesOf, stateToFrontmatter } from '../nextwiki/state';

const page = { wikiId: 1, path: 'note.md', mode: 'published' as const };
const frontmatter = { state: { variables: { visits: 1, met: false, arrays: { people: ['Karina'] } } } };

test('a directive update shows in the live state at once', () => {
  const next = applyStateUpdate(page, frontmatter, (saved) => ({
    ...saved,
    variables: { ...saved.variables, visits: 2 },
  }));
  assert.equal(next.variables.visits, 2);
  assert.equal(statesOf(page, frontmatter).liveState.variables.visits, 2);
  // The saved state still comes from the page until an editor writes it.
  assert.equal(statesOf(page, frontmatter).defaultState.variables.visits, 1);
});

test('state is written back in the shape the Obsidian adapter writes', () => {
  const { defaultState } = statesOf(page, frontmatter);
  assert.deepEqual(stateToFrontmatter(defaultState), {
    data: {},
    variables: { visits: 1, met: false, arrays: { people: ['Karina'] } },
  });
});

test('a page with no state starts empty, and editing its frontmatter updates the live state', () => {
  const editor = { wikiId: 2, path: 'new.md', mode: 'working' as const };
  assert.deepEqual(statesOf(editor, {}).liveState.variables, {});
  const typed = { state: { variables: { met: true, mood: 'calm' } } };
  assert.equal(statesOf(editor, typed).liveState.variables.met, true);
});

test('live edits survive a change to another saved variable', () => {
  const editor = { wikiId: 3, path: 'x.md', mode: 'working' as const };
  const before = { state: { variables: { met: true, visits: 1 } } };
  const { liveState } = statesOf(editor, before);
  liveState.variables.met = false;
  const after = { state: { variables: { met: true, visits: 5 } } };
  const now = statesOf(editor, after).liveState.variables;
  assert.equal(now.met, false);
  assert.equal(now.visits, 5);
});

test('a saved update is not applied twice when the page comes back with it', () => {
  const editor = { wikiId: 4, path: 'y.md', mode: 'working' as const };
  const fm = { state: { variables: { visits: 1 } } };
  applyStateUpdate(editor, fm, (s) => ({ ...s, variables: { ...s.variables, visits: 2 } }), [], true);
  const saved = { state: { variables: { visits: 2 } } };
  assert.equal(statesOf(editor, saved).liveState.variables.visits, 2);
});

test('only a state object counts as state, for opening the sidebar', () => {
  assert.equal(hasState(frontmatter), true);
  assert.equal(hasState({ title: 'Plain' }), false);
  assert.equal(hasState({ state: null }), false);
  assert.equal(hasState({ state: ['a'] }), false);
  assert.equal(hasState({ state: 'on' }), false);
});
