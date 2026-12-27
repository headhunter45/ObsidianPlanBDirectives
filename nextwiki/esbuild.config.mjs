import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

fs.mkdirSync(distDir, { recursive: true });

/**
 * CodeMirror comes from the wiki's editor (window.NextWiki.codemirror), so
 * the plugin's extensions share the editor's instances. The live preview
 * file imports editorLivePreviewField from 'obsidian'; in the wiki that
 * field comes from NextWiki too.
 */
const hostModules = {
  '@codemirror/state': 'window.NextWiki.codemirror.state',
  '@codemirror/view': 'window.NextWiki.codemirror.view',
  obsidian: '{ editorLivePreviewField: window.NextWiki.codemirror.editorLivePreviewField }',
};

const useHostModules = {
  name: 'nextwiki-host-modules',
  setup(build) {
    build.onResolve({ filter: /^(@codemirror\/(state|view)|obsidian)$/ }, (args) => ({
      path: args.path,
      namespace: 'nextwiki-host',
    }));
    build.onLoad({ filter: /.*/, namespace: 'nextwiki-host' }, (args) => ({
      contents: `if (!window.NextWiki) { throw new Error('Plan B Extensions must load inside NextWiki'); }\nmodule.exports = ${hostModules[args.path]};`,
      loader: 'js',
    }));
  },
};

await esbuild.build({
  entryPoints: [path.join(__dirname, 'main.tsx')],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  logLevel: 'info',
  minify: true,
  sourcemap: false,
  treeShaking: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [useHostModules],
  outfile: path.join(distDir, 'main.js'),
});

// Shared directive styles plus the wiki's own (dialog, panel spacing).
const sharedCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'directives.css'), 'utf8');
const wikiCss = fs.readFileSync(path.join(__dirname, 'styles.css'), 'utf8');
fs.writeFileSync(path.join(distDir, 'styles.css'), `${sharedCss}\n${wikiCss}`, 'utf8');
// The same version as the Obsidian build, from Git tags.
const version = execFileSync('bash', [path.join(__dirname, '..', 'tools', 'compute-version.sh')], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
}).trim();
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
fs.writeFileSync(
  path.join(distDir, 'manifest.json'),
  JSON.stringify({ ...manifest, version }, null, 2) + '\n',
  'utf8'
);

console.log(`NextWiki plugin ${version} build complete: nextwiki/dist/{main.js, manifest.json, styles.css}`);
console.log('Install it with: php occ nextwiki:plugin:install /path/to/nextwiki/dist');
