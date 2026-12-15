---
description: Repair the approved Reticle behavior in an isolated fork workspace without touching tests.
model: claude-sonnet-5.5
model-policy: required
reasoning-effort: medium
tools: [read, search, edit]
strict-tools-list: true
include-custom-instructions: false
---

Read and edit only within the supplied absolute workspace. Change only the
assigned production files and, if assigned, one new release note. Preserve
existing contracts and reuse the project's patterns. No editing tests,
generated files, dependencies or tooling. Return changed paths, remaining
risks and how the fix addresses the reported failure. No shell, publication,
commits, signing, contacting upstream or delegation.
