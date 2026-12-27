// Copies the built plugin from obsidian/dist into an Obsidian vault.
// The vault is machine-specific, so it comes from OBSIDIAN_VAULT, which can be
// set in the shell or in a gitignored .env file at the repository root. The shell
// value wins.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(repoRoot, 'obsidian', 'dist');
const envFile = path.join(repoRoot, '.env');

// loadEnvFile does not overwrite variables that are already set.
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const vault = process.env.OBSIDIAN_VAULT;

if (!vault) {
  console.error(
    'OBSIDIAN_VAULT is not set. Set it to your vault folder, or copy .env.example to .env and edit it.'
  );
  process.exit(1);
}
if (!fs.existsSync(path.join(vault, '.obsidian'))) {
  console.error(`OBSIDIAN_VAULT is not an Obsidian vault (no .obsidian folder): ${vault}`);
  process.exit(1);
}

const { id } = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.json'), 'utf8'));
const pluginDir = path.join(vault, '.obsidian', 'plugins', id);

fs.mkdirSync(pluginDir, { recursive: true });
for (const file of ['main.js', 'manifest.json', 'styles.css']) {
  fs.copyFileSync(path.join(distDir, file), path.join(pluginDir, file));
}

console.log(`Deployed ${id} to ${pluginDir}`);
