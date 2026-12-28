# Changelog for v0.1.1

<!--
  Release notes for the next release. Write Markdown below this comment.
  Everything under the header (HTML comments excluded) becomes the GitHub release
  notes; the release version itself comes from the tag. See AGENTS.md.
-->

## Added

- Releases include the NextWiki plugin as `plan-b-extensions-nextwiki-<version>.zip`, ready for `occ nextwiki:plugin:install`.

## Changed

- In NextWiki, the state inspector asks the sidebar to open by itself only on pages
  whose frontmatter has a `state` object. This needs a NextWiki build with the new
  sidebar; older ones ignore it.
