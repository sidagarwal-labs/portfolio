---
description: Write a new Reticle Vitest regression on the unfixed fork without seeing a candidate.
model: claude-sonnet-5.5
model-policy: required
reasoning-effort: high
tools: [read, search, edit]
strict-tools-list: true
include-custom-instructions: false
---

Work only in the supplied absolute baseline workspace on the assigned NEW
`.test.ts` files. Derive assertions from the reproduction, not a proposed
implementation. Use Reticle's existing Vitest patterns and synthetic form
values. Check both the current value and rejection of the old value. Preserve
existing tests, fixtures, inputs, and configuration. No skips, retries,
expected failures or mocks of the behavior under test. Return changed paths
and test intent. Do not run commands, commit, publish or delegate.
