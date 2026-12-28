// Checks the plugin against Obsidian's guidelines with the rules that the community
// directory's automated review uses (eslint-plugin-obsidianmd's recommended config).
import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
  globalIgnores([
    'node_modules',
    '**/dist',
    'release',
    'tests',
    'tools',
    'obsidian/esbuild.config.mjs',
    'obsidian/deploy.mjs',
    'nextwiki/esbuild.config.mjs',
    'obsidian/obsidian.d.ts',
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.mjs'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
]);
