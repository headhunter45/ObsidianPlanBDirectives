---
id: 975662ec-9695-4142-afff-1311b3874695
title: Research data files for the asset workflow
type: spike
status: triage
size: medium
created_at: 2026-12-28T04:00:19.821483+00:00
author:
  name: Tom Hicks
  email: headhunter3@gmail.com
tags:
  - spike
  - research
---

# Research data files for the asset workflow

## Research Questions

1. **One data file per asset.** Today each asset has an `asset/item` note and one Markdown note per
   attempt. Can each asset item instead keep its attempts and variations in one JSON or CSV file,
   with each attempt's images, models, audio and data listed in it? What shape should that file
   have, and should it sit beside the item note or be linked from its frontmatter?
2. **Buttons that write to it.** Approve, review, reject and their undo actions would update that
   file instead of frontmatter. Adding an attempt adds a row and its files. How do the editors
   for description and notes write back, and how are two edits at once handled?
3. **Obsidian Bases.** Can Bases show rows from a JSON or CSV file, or give properties to files
   that can't have frontmatter, such as images and 3D models? Check the current plugin API.
4. **Fallback: a query code block.** Where Bases can't, a fenced code block that queries JSON and
   CSV files with Bases-like filters, sorting and columns, rendered as a table or cards. The same
   block should work in Obsidian and NextWiki. Is the Bases `.base` YAML a good syntax to borrow?
5. **NextWiki.** Its design already has data files that can be queried like Bases and that add
   properties to files without frontmatter. Check that the asset files fit that design.
6. **Migration.** A script that turns the existing attempt notes into the new data files.

## Notes so far

- December 2026, from Obsidian's developer docs: plugins can add new kinds of Bases views
  (`registerBasesView`), which read the rows Bases already found. Nothing there lets a plugin add
  rows from other files or add functions to formulas. A forum request for plugin functions in
  Bases (January 2026) has no answer from the team yet.
- So in Obsidian the options look like: generated notes (the plugin keeps the JSON as the source
  and writes the small notes Bases needs), a custom view that reads the JSON itself, or the query
  code block. Tom prefers the query code block where Bases makes it hard.
- Sources: https://docs.obsidian.md/plugins/guides/bases-view and
  https://forum.obsidian.md/t/bases-api-for-plugins-to-add-custom-functions/109612

## Findings & Recommendations

Record investigation results and next steps.

## Overview
Look into keeping each asset's attempts in one JSON or CSV file and how to query them in Obsidian and NextWiki.
