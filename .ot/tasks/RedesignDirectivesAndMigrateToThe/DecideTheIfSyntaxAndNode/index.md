---
id: b5080700-19f3-4876-8156-67e1fa4ce0d0
title: Confirm the if syntax and write its grammar and test cases
type: task
status: triage
size: small
created_at: 2026-12-28T04:00:13.919533+00:00
updated_at: 2026-12-28T04:47:33.200335+00:00
parent: 4ce2459e-860f-4acb-8d29-8ca3b8aeca3e
author:
  name: Tom Hicks
  email: headhunter3@gmail.com
---

# Confirm the if syntax and write its grammar and test cases

## Overview

Confirm the brace form `:::if{expression}`. The other project has its own parser, so the quoted form gains it nothing; remark-directive tools get a rewrite step to `attributes.expr`. Write the short grammar for the expression subset and the shared JSON test cases.


## Acceptance Criteria

- [ ] Done as the overview and docs/directives-redesign.md describe
