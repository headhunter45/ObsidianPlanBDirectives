# Changelog for v0.1.0

<!--
  Release notes for the next release. Write Markdown below this comment.
  Everything under the header (HTML comments excluded) becomes the GitHub release
  notes; the release version itself comes from the tag. See AGENTS.md.
-->

First release. See the [README](https://github.com/headhunter45/ObsidianPlanBDirectives#readme) for how to use each feature.

## Added

- Conditional text with `:if` and `:unless`, based on variables, flags, enums and arrays kept in a note's frontmatter.
- `:var`, `:flag` and `:property` to show values in a note.
- Styling, badge, callout, dialogue, choice, comment and TODO directives.
- A State Inspector in the right sidebar for trying out values live, then saving them to frontmatter or resetting.
- Support for both Reading View and Live Preview.
- Custom directives loaded from a JavaScript file in the vault.
- Expressions in `expr` attributes and `:var` are read by the plugin instead of run as JavaScript, so they can only see the note's state.
- Review tools for Plan B asset attempts, on attempt notes and Bases cards.
- A NextWiki version of the plugin, with the same directives, state, Live Preview, State Inspector and asset review. Build it with `yarn build:nextwiki`.
