---
id: ee150d9c-327f-4fb5-92cf-78c31f9b2fb8
title: List Plan B Extensions in Obsidian's community plugins
type: task
status: triage
size: medium
created_at: 2026-12-28T02:45:50.875243+00:00
author:
  name: Tom Hicks
  email: headhunter3@gmail.com
---

# List Plan B Extensions in Obsidian's community plugins

## Overview

Get the plugin into Obsidian's community plugin directory, following docs/obsidian-community-release.md.


## Steps

See docs/obsidian-community-release.md.

- [ ] Decide the release tag format: tags without `v`, or a second release under the bare version
- [ ] Decide what happens to custom directives from a vault file, which use `new Function`
- [ ] Get `yarn lint` to report no errors from `obsidianmd/` rules
- [ ] Decide whether to clear the `typescript-eslint` type-safety errors before submitting
- [ ] Release a version with the root manifest and the new id, so `main` carries it
- [ ] Submit the repository at community.obsidian.md and fix what the automated review reports
- [ ] Announce the plugin in the forum and on Discord

## Acceptance Criteria

- [ ] Plan B Extensions can be installed from Settings → Community plugins
- [ ] A new release reaches installed copies as an update
