// Bundles the TypeScript tests, replacing the "obsidian" module with a stub, then runs
// everything with Node's test runner.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(testsDir, 'dist');
const files = fs.readdirSync(testsDir);

fs.rmSync(outDir, { recursive: true, force: true });
await esbuild.build({
  entryPoints: files.filter((f) => /\.test\.tsx?$/.test(f)).map((f) => path.join(testsDir, f)),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outExtension: { '.js': '.cjs' },
  alias: { obsidian: path.join(testsDir, 'obsidian-stub.ts') },
  outdir: outDir,
  logLevel: 'warning',
});

const tests = [
  ...files.filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(testsDir, f)),
  ...fs.readdirSync(outDir).map((f) => path.join(outDir, f)),
];
const { status } = spawnSync(process.execPath, ['--test', ...tests], { stdio: 'inherit' });
process.exit(status ?? 1);
