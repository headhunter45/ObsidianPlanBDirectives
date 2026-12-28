---
id: 4ce2459e-860f-4acb-8d29-8ca3b8aeca3e
title: Redesign directives and migrate to the new syntax
type: epic
status: planned
size: large
created_at: 2026-12-28T04:00:04.831602+00:00
author:
  name: Tom Hicks
  email: headhunter3@gmail.com
tags:
  - epic
---

# Redesign directives and migrate to the new syntax

## Objective

Notes that use Plan B work the same in Obsidian, NextWiki and the other project that reads them,
with no JavaScript from vault files. The plan is in docs/directives-redesign.md.

## Subtasks & Deliverables

- [ ] Decide the if syntax and node shape with the other project
- [ ] Publish the shared parser and expression checker
- [ ] Declare basic directives in a file
- [ ] Add registerHelper and declarative helpers
- [ ] Replace custom-directives.js with registerDirective
- [ ] Parse :::if{expression} and keep reading old forms
- [ ] Write the directive migration script
- [ ] Update the other project for the new syntax
- [ ] Migrate the vault and drop the old forms
- [ ] Split the plugin into its three pieces

## Overview
Split Plan B into basic directives, state and conditionals, and the asset workflow; replace vault JavaScript with declarative files, registerDirective and registerHelper; move to :::if{expression}; migrate the vault and the other project that reads it. Plan: docs/directives-redesign.md.
