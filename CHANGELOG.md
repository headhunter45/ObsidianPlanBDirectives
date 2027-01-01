# Changelog for 0.1.1

<!--
  Release notes for the next release. Write Markdown below this comment.
  Everything under the header (HTML comments excluded) becomes the GitHub release
  notes; the release version itself comes from the tag. See AGENTS.md.
-->

## Added

- Releases include the NextWiki plugin as `plan-b-extensions-nextwiki-<version>.zip`, ready for `occ nextwiki:plugin:install`.

## Changed

- The plugin id is now `plan-b-extensions`, as Obsidian's community directory doesn't allow "obsidian" in an id. Rename the plugin folder from `obsidian-plan-b-extensions` to `plan-b-extensions` before updating to keep your settings.
- Releases are tagged with the bare version, such as `0.1.1`, which is the tag Obsidian downloads from.
- Debug notices from the directive compiler go to the console's verbose level instead of its info level.
- In NextWiki, the state inspector asks the sidebar to open by itself only on pages
  whose frontmatter has a `state` object. This needs a NextWiki build with the new
  sidebar; older ones ignore it.
- Building needs Node.js 24, as `.nvmrc` and `engines` in package.json now say; CI and release
  builds read the version from `.nvmrc`.
