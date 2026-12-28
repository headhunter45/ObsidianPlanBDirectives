import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

fs.mkdirSync(distDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(__dirname, 'main.tsx')],
  bundle: true,
  external: ['obsidian', 'electron', '@codemirror/state', '@codemirror/view'],
  format: 'cjs',
  target: 'es2020',
  logLevel: 'info',
  sourcemap: false,
  treeShaking: true,
  outfile: path.join(distDir, 'main.js'),
});

// Combine shared normal CSS (src/core/directives.css) into obsidian/styles.css and obsidian/dist/styles.css
const sharedCss = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'core', 'directives.css'),
  'utf8'
);
fs.writeFileSync(path.join(__dirname, 'styles.css'), sharedCss, 'utf8');
fs.writeFileSync(path.join(distDir, 'styles.css'), sharedCss, 'utf8');

// The built manifest gets its version from Git tags, not from the root manifest.json.
const version = execFileSync('bash', [path.join(__dirname, '..', 'tools', 'compute-version.sh')], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
}).trim();
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
fs.writeFileSync(
  path.join(distDir, 'manifest.json'),
  JSON.stringify({ ...manifest, version }, null, 2) + '\n',
  'utf8'
);

console.log(
  `Obsidian plugin ${version} build complete: obsidian/dist/{main.js, manifest.json, styles.css}`
);
