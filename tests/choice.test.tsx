import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TFile } from 'obsidian';
import CustomDirectivesPlugin from '../obsidian/main';

function findButton(node: any): any {
  if (Array.isArray(node)) return node.map(findButton).find(Boolean);
  if (!node || typeof node !== 'object') return undefined;
  return node.type === 'button' ? node : findButton(node.props?.children);
}

function setup() {
  const frontmatter: any = {
    state: {
      variables: {
        met: true,
        visits: 1,
        mood: { value: 'calm', options: ['calm', 'angry'] },
        arrays: { people: ['Karina'] },
      },
    },
  };
  const file = new (TFile as any)('note.md');
  const plugin: any = new (CustomDirectivesPlugin as any)({
    workspace: { getActiveFile: () => file, getLeavesOfType: () => [] },
    vault: { getAbstractFileByPath: () => file },
    metadataCache: { getFileCache: () => ({ frontmatter }) },
    fileManager: { processFrontMatter: async (_: any, edit: any) => edit(frontmatter) },
  });
  const live = () => plugin.getActiveStates().liveState;
  live();

  return {
    live,
    saved: () => frontmatter.state.variables,
    editLive: (variables: any) =>
      plugin.setActiveLiveState({
        ...live(),
        variables: { ...live().variables, ...variables },
      }),
    async click(attrs: string) {
      let element: any;
      plugin.renderDirectiveSection({
        root: { render: (rendered: any) => (element = rendered) },
        sourcePath: 'note.md',
        rawBlock: `:::choice{${attrs}}\nText\n:::`,
        frontmatter: {},
      });
      findButton(element).props.onClick();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

test('flips a boolean in the note and in frontmatter', async () => {
  const note = setup();
  await note.click('flag="met"');
  assert.equal(note.saved().met, false);
  assert.equal(note.live().variables.met, false);
  await note.click('flag="met"');
  assert.equal(note.live().variables.met, true);
});

test('moves an enum to its next option and wraps around', async () => {
  const note = setup();
  await note.click('var="mood"');
  assert.equal(note.saved().mood.value, 'angry');
  assert.equal(note.live().variables.mood.value, 'angry');
  await note.click('var="mood"');
  assert.equal(note.live().variables.mood.value, 'calm');
});

test('starts from the value on screen when it differs from the saved one', async () => {
  const note = setup();
  note.editLive({ met: false });
  await note.click('flag="met"');
  assert.equal(note.live().variables.met, true);
  assert.equal(note.saved().met, true);
});

test('keeps other live edits without saving them', async () => {
  const note = setup();
  note.editLive({ visits: 9 });
  await note.click('flag="met"');
  assert.equal(note.live().variables.visits, 9);
  assert.equal(note.saved().visits, 1);
  assert.deepEqual(note.saved().arrays, { people: ['Karina'] });
});
