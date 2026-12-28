---
id: 0b725948-a104-46c1-a1c8-29923a97ab11
title: Replace custom-directives.js with registerDirective
type: feature
status: planned
size: medium
created_at: 2026-12-28T04:00:14.745056+00:00
parent: 4ce2459e-860f-4acb-8d29-8ca3b8aeca3e
author:
  name: Tom Hicks
  email: headhunter3@gmail.com
tags:
  - feature
---

# Replace custom-directives.js with registerDirective

## Design / Technical Notes

See docs/directives-redesign.md.

## Overview
Expose registerDirective to other plugins and drop the vault script loader and new Function, which clears the last obsidianmd review error.
