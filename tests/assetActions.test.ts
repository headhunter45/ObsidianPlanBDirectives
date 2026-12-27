import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AssetNote, AssetNoteStore, attemptStatus, runAssetAction } from '../src/core/assetActions';

function store(notes: AssetNote[]) {
  const messages: string[] = [];
  const s: AssetNoteStore = {
    notes: () => notes,
    setProperties: async (path, patch) => {
      Object.assign(notes.find((n) => n.path === path)!.frontmatter, patch);
    },
    notify: (message) => messages.push(message),
  };
  return { s, messages, fm: (path: string) => notes.find((n) => n.path === path)!.frontmatter };
}

function asset() {
  return store([
    { path: 'item.md', frontmatter: { document_type: 'asset/item', asset_id: 'sword', approved_attempt_id: '' } },
    { path: 'a1.md', frontmatter: { document_type: 'asset/attempt', asset_id: 'sword', attempt_id: 'a1', status: 'rejected' } },
    { path: 'a2.md', frontmatter: { document_type: 'asset/attempt', asset_id: 'sword', attempt_id: 'a2', status: 'unreviewed' } },
  ]);
}

test('approving a rejected attempt approves it and brings it back to unreviewed', async () => {
  const { s, fm } = asset();
  assert.equal(await runAssetAction(s, { op: 'approve', asset: 'sword', attempt: 'a1' }), true);
  assert.equal(fm('item.md').approved_attempt_id, 'a1');
  assert.equal(fm('a1.md').status, 'unreviewed');
});

test('rejecting the approved attempt clears the approval', async () => {
  const { s, fm } = asset();
  await runAssetAction(s, { op: 'approve', asset: 'sword', attempt: 'a2' });
  await runAssetAction(s, { op: 'reject', asset: 'sword', attempt: 'a2' });
  assert.equal(fm('a2.md').status, 'rejected');
  assert.equal(fm('item.md').approved_attempt_id, '');
});

test('unapprove only clears the attempt that is approved', async () => {
  const { s, fm, messages } = asset();
  await runAssetAction(s, { op: 'approve', asset: 'sword', attempt: 'a2' });
  assert.equal(await runAssetAction(s, { op: 'unapprove', asset: 'sword', attempt: 'a1' }), false);
  assert.equal(fm('item.md').approved_attempt_id, 'a2');
  assert.match(messages.at(-1)!, /not the currently approved/);
  assert.equal(await runAssetAction(s, { op: 'unapprove', asset: 'sword', attempt: 'a2' }), true);
  assert.equal(fm('item.md').approved_attempt_id, '');
});

test('review, unreview and restore set the attempt status', async () => {
  const { s, fm } = asset();
  await runAssetAction(s, { op: 'review', asset: 'sword', attempt: 'a2' });
  assert.equal(fm('a2.md').status, 'reviewed');
  await runAssetAction(s, { op: 'unreview', asset: 'sword', attempt: 'a2' });
  assert.equal(fm('a2.md').status, 'unreviewed');
  await runAssetAction(s, { op: 'restore', asset: 'sword', attempt: 'a1' });
  assert.equal(fm('a1.md').status, 'unreviewed');
});

test('edit actions ask the adapter to open the field editor', async () => {
  const { s } = asset();
  const result = await runAssetAction(s, { op: 'edit-notes', asset: 'sword', attempt: 'a2' });
  assert.ok(typeof result === 'object');
  assert.equal(result.field, 'notes');
  assert.equal(result.attempt.path, 'a2.md');
});

test('missing ids and unknown actions change nothing', async () => {
  const { s, messages } = asset();
  assert.equal(await runAssetAction(s, { op: 'approve', asset: '' }), false);
  assert.equal(await runAssetAction(s, { op: 'approve', asset: 'sword' }), false);
  assert.equal(await runAssetAction(s, { op: 'launch', asset: 'sword', attempt: 'a1' }), false);
  assert.equal(await runAssetAction(s, { op: 'reject', asset: 'sword', attempt: 'nope' }), false);
  assert.equal(messages.length, 4);
});

test('attempt status reads approval and review state', async () => {
  const { s } = asset();
  await runAssetAction(s, { op: 'approve', asset: 'sword', attempt: 'a2' });
  const status = attemptStatus(s, 'sword', 'a2');
  assert.equal(status.isApproved, true);
  assert.equal(status.approvedId, 'a2');
  assert.equal(attemptStatus(s, 'sword', 'a1').isRejected, true);
});
