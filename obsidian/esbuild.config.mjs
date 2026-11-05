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

fs.copyFileSync(
  path.join(__dirname, 'manifest.json'),
  path.join(distDir, 'manifest.json')
);

console.log('Obsidian plugin build complete: obsidian/dist/{main.js, manifest.json, styles.css}');
