# Listing Plan B Extensions in Obsidian's community plugins

This covers getting the plugin into Obsidian's community plugin directory, so people can install
it from **Settings → Community plugins** and get updates there. The GitHub release steps are in
[AGENTS.md](../AGENTS.md#releasing).

## How the directory works now

Obsidian moved plugin submission to a web directory with an automated review
([Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin)). You no longer
open a pull request against `obsidianmd/obsidian-releases` to add an entry to
`community-plugins.json`. You sign in at <https://community.obsidian.md>, link your GitHub
account, and add the repository. The review runs on its own, and the directory shows what to fix.

Once listed, Obsidian finds updates by reading `manifest.json` on the repository's default branch
(`main`), then downloading `main.js`, `manifest.json` and `styles.css` from the GitHub release whose
tag equals that version.

## What a submission needs

- **`README.md` and `LICENSE`** at the repository root. Both exist (MIT).
- **`manifest.json` at the repository root**, read from the default branch. It moved there from
  `obsidian/manifest.json` for this. Its rules:
  - `id` is unique and doesn't contain "obsidian". It is now `plan-b-extensions`; it was
    `obsidian-plan-b-extensions`.
  - `description` starts with an action, ends with a period, has no emoji and is at most 250
    characters.
  - `minAppVersion` is the oldest Obsidian version the plugin works with (now 1.5.0).
  - `isDesktopOnly` is `true` only if the plugin uses Node.js or Electron APIs. Plan B doesn't,
    so it stays `false`.
  - `fundingUrl` only if you take donations. There is none.
- **A GitHub release per version** whose tag is exactly the manifest's version, with `main.js`,
  `manifest.json` and optionally `styles.css` attached as files. The release build already
  attaches all three; see the tag problem below.
- **Code that passes the automated review.** It checks the
  [submission requirements](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins)
  and [plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines) with
  ESLint and `eslint-plugin-obsidianmd`. Run the same checks with `yarn lint`.

## Where Plan B stands

Already changed for the review:

- The id no longer contains "obsidian", and the manifest is at the root with a description in
  the required form.
- Elements are cleared with `replaceChildren()` instead of `innerHTML = ''`.
- Fixed inline styles moved to CSS, and hiding uses the `hidden` attribute.
- Markdown rendered in the asset field editor and attempt headers belongs to a component with the
  right lifetime, not to the plugin.
- Compiler notices go to `console.debug`, so they stay out of the default console.
- Timers use `window.setTimeout`, for popout windows.

Still open, and needing a decision:

1. **Release tags.** Obsidian downloads release files from the tag that equals the manifest
   version, such as `0.1.1`. This repository tags releases `v0.1.1`, so Obsidian wouldn't find
   them. Either tag releases without the `v` (which means changing
   [tools/compute-version.sh](../tools/compute-version.sh) and both workflows), or have the
   Release workflow also publish a release under the bare version. Tagging without the `v` is
   simpler and is what most plugins do.
2. **Custom directives from a vault file.** The plugin runs that file with `new Function`, and the
   review reports it as an error (`no-new-func`, `no-implied-eval`). Options: leave that feature
   out of the listed build, or replace it with declarative custom directives (templates with
   expressions, no code), as planned for NextWiki.
3. **TypeScript strictness.** `yarn lint` also reports about 370 type-safety errors from
   `typescript-eslint` (`no-unsafe-*` on values typed `any`). It isn't clear whether the review
   blocks on these. Typing the frontmatter and directive values would clear most of them.
4. **Warnings** that don't block: `createEl()` instead of `document.createElement`,
   `activeDocument` instead of `document`, and settings search definitions for Obsidian 1.13.
   The shared asset UI in `src/assets/` also runs in NextWiki, so it uses plain DOM calls.

Moving to the new id changes the plugin's folder from `obsidian-plan-b-extensions` to
`plan-b-extensions`. Anyone with the old folder should rename it before updating, to keep their
settings. The README says so.

## Steps

1. Settle the tag format (open item 1) and make the next release with it.
2. Settle custom directives (open item 2), and run `yarn lint` until it reports no errors from
   `obsidianmd/` rules.
3. Make sure `main` has the root `manifest.json` with the released version. The Release workflow
   fast-forwards `main` to the tag, so it does once a release is made.
4. Sign in at <https://community.obsidian.md> with your Obsidian account and link your GitHub
   account.
5. Choose **Add a plugin or theme** under **Set up and claim**, and pick this repository.
6. Fix what the automated review reports, and publish a new release with a higher version for
   each round. The plugin can't be installed until the review passes.
7. Announce it in the forum's Share & showcase section and Discord's `#updates` channel, which
   needs the `developer` role.
