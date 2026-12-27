import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyStateUpdate, statesOf, stateToFrontmatter } from '../nextwiki/state';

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
