# Plan B Extensions for NextWiki

The NextWiki side of Plan B Extensions. It shares `src/core` (directive compiler, condition engine, document state) and the asset review rules with the Obsidian plugin in `obsidian/`, so a page behaves the same in both apps.

## Build and install

```sh
yarn install
yarn build:nextwiki                      # writes nextwiki/dist/{main.js, styles.css, manifest.json}, versioned from Git tags like the Obsidian build
php occ nextwiki:plugin:install /path/to/nextwiki/dist
```

The Nextcloud admin runs the last command on the server. Run it again after each build to update the plugin. `php occ nextwiki:plugin:remove plan-b-extensions` takes it out.

## What it does in the wiki

- **Directives**: blocks that use a known directive (`:::if`, `:var[...]`, `::choice[...]` and the rest, plus your custom ones) are drawn by the shared compiler. Other blocks, such as admonitions or `:smile:`, stay with the wiki's own renderer.
- **Document state**: the default state comes from the `state` frontmatter key. Live state stays in the browser while the page is open. Editors on the working copy can save it back to frontmatter; on the published page, readers' choices only change their own live state, since nothing changes for readers until the next publish.
- **Live preview**: the same CodeMirror decorations as in Obsidian, in NextWiki's editor. Saving state while editing changes the editor's text, which goes in with the next Save.
- **State inspector**: a Document state panel beside every page. Editors can add the first variables to a page from it; saving writes them to the page's `state` frontmatter in the working copy.
- **Asset review**: `obsidian://planb-asset?...` links on Bases cards, the "📝 Description" and "📝 Notes" card labels, and the action bar on `asset/attempt` pages all work as in Obsidian. Changes land in the working copy, so an approval reaches readers once the item and attempt notes are published.
- **Custom directives**: `scripts/custom-directives.js` in the wiki loads only after an editor approves that exact version in NextWiki's wiki settings.

## How it is built

- `nextwiki/nextwiki.d.ts` is NextWiki's plugin interface (MIT), copied from NextWiki's `types/nextwiki-plugin.d.ts`. Copy it again when NextWiki's interface version changes.
- CodeMirror and `editorLivePreviewField` come from the wiki's editor (`window.NextWiki.codemirror`), so `obsidian/livePreviewExtension.tsx` runs unchanged against `LivePreviewHost`.
- React is bundled in production mode.

Settings from the Obsidian plugin aren't configurable in the wiki yet: the state key is `state` and the custom directives file is `scripts/custom-directives.js`.
