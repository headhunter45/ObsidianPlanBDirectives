---
id: 1f305f54-c1a4-4de7-8d93-4052c5456ce6
title: Add registerHelper and declarative helpers
type: feature
status: planned
size: medium
created_at: 2026-12-28T04:00:14.540647+00:00
parent: 4ce2459e-860f-4acb-8d29-8ca3b8aeca3e
author:
  name: Tom Hicks
  email: headhunter3@gmail.com
tags:
  - feature
---

# Add registerHelper and declarative helpers

## Summary

Describe the user-facing feature or enhancement.

## Requirements

- [ ] Requirement 1
- [ ] Requirement 2

## Design / Technical Notes

Architecture decisions and technical implementation details.

## Overview
Add helpers.yaml and a registerHelper API, with name arguments and bare zero-argument helpers. Move isWinning, isCurrentScene, hasVisitedScene and the other game checks out of the condition engine into helpers.
