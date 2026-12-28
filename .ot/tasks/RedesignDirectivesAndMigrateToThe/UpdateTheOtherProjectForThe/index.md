---
id: a6a8c161-c483-4af1-96b4-aa193a15391a
title: Update the other project for the new syntax
type: task
status: triage
size: medium
created_at: 2026-12-28T04:00:15.365817+00:00
parent: 4ce2459e-860f-4acb-8d29-8ca3b8aeca3e
author:
  name: Tom Hicks
  email: headhunter3@gmail.com
---

# Update the other project for the new syntax

## Overview

Its own parser builds a mostly linear node tree and evaluates nodes into text spans. Have it read the braces of if, unless and var as one expression while keeping the old forms, evaluate the expression language with helpers from helpers.yaml, and pass the shared test cases before the vault is migrated.


## Acceptance Criteria

- [ ] Done as the overview and docs/directives-redesign.md describe
