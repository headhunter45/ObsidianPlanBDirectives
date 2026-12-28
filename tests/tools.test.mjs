import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Creates a throwaway repository containing the tools, on one untagged commit.
function setup(t, notes = '- Something new.') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tools-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const run = (command, ...args) => {
    const result = spawnSync(command, args, { cwd: dir, encoding: 'utf8' });
    return { ok: result.status === 0, out: result.stdout.trim(), err: result.stderr.trim() };
  };
  const git = (...args) => {
    const result = run('git', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args);
    assert.ok(result.ok, result.err);
  };
  const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8');

  fs.cpSync(path.join(root, 'tools'), path.join(dir, 'tools'), { recursive: true });
  for (const file of ['package.json', 'manifest.json']) {
    fs.writeFileSync(path.join(dir, file), '{\n  "name": "x",\n  "version": "0.1.0"\n}\n');
  }
  fs.writeFileSync(
    path.join(dir, 'CHANGELOG.md'),
    `# Changelog for v0.1.0\n\n<!--\n  A comment.\n-->\n\n${notes}\n`
  );
  git('init', '-q');
  const commit = () => git('commit', '-q', '--no-gpg-sign', '--allow-empty', '-m', 'Commit');
  commit();

  return {
    commit,
    read,
    tag: (...names) => names.forEach((name) => git('tag', '--no-sign', name)),
    version: () => run('tools/compute-version.sh').out,
    changelog: (...args) => run('tools/changelog.sh', ...args),
  };
}

test('version without tags', (t) => {
  assert.equal(setup(t).version(), '0.0.1-dev');
});

test('version of tagged and later commits', (t) => {
  const repo = setup(t);
  repo.tag('0.1.0-dev');
  assert.equal(repo.version(), '0.1.0-dev');
  repo.commit();
  assert.equal(repo.version(), '0.1.0-dev');
  repo.tag('0.1.0-rc1');
  assert.equal(repo.version(), '0.1.0-rc1');
  repo.tag('0.1.0', 'not-a-version');
  assert.equal(repo.version(), '0.1.0');
  repo.commit();
  assert.equal(repo.version(), '0.1.1-dev');
});

test('version compares numbers, not text', (t) => {
  const repo = setup(t);
  repo.tag('0.9.0', '0.10.0');
  assert.equal(repo.version(), '0.10.0');
});

test('older tags with a v still count', (t) => {
  const repo = setup(t);
  repo.tag('v0.1.0');
  assert.equal(repo.version(), '0.1.0');
  repo.commit();
  assert.equal(repo.version(), '0.1.1-dev');
  repo.tag('0.1.1-dev');
  repo.commit();
  assert.equal(repo.version(), '0.1.1-dev');
  repo.tag('0.1.1');
  assert.equal(repo.version(), '0.1.1');
  assert.ok(repo.changelog('reset', '--force').ok);
  assert.equal(repo.changelog('get-version').out, '0.1.2');
});

test('changelog notes leave out the header and comments', (t) => {
  const repo = setup(t);
  assert.equal(repo.changelog('get-version').out, '0.1.0');
  assert.equal(repo.changelog('notes').out, '- Something new.');
  assert.equal(setup(t, '').changelog('notes').ok, false);
});

test('reset starts the next version everywhere', (t) => {
  const repo = setup(t);
  repo.tag('0.1.0');
  const result = repo.changelog('reset');
  assert.ok(result.ok, result.err);
  assert.equal(repo.changelog('get-version').out, '0.1.1');
  assert.equal(repo.changelog('notes').ok, false);
  for (const file of ['package.json', 'manifest.json']) {
    assert.equal(repo.read(file), '{\n  "name": "x",\n  "version": "0.1.1"\n}\n');
  }
});

test('reset accepts a version', (t) => {
  const repo = setup(t);
  repo.tag('0.1.0');
  assert.ok(repo.changelog('reset', 'v0.2.0').ok);
  assert.equal(repo.changelog('get-version').out, '0.2.0');
  assert.equal(repo.changelog('reset', '--force', '1.2').ok, false);
});

test('reset refuses to discard unreleased notes', (t) => {
  const repo = setup(t);
  repo.tag('0.1.0-dev');
  assert.equal(repo.changelog('reset', '0.1.1').ok, false);
  assert.match(repo.read('CHANGELOG.md'), /Something new/);
  assert.match(repo.read('package.json'), /0\.1\.0/);
  assert.ok(repo.changelog('reset', '--force', '0.1.1').ok);
});
