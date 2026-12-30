# Design and engineering contract

This is the review contract for portfolio changes, including software-factory
proposals. The Portfolio factory may redesign the default UI, improve a
journey or add a capability, not just repair defects. Preserve the product's
capabilities and distinct views rather than imposing a new component library
or making every view look alike. The [portfolio guide](portfolio-guide.md) describes the
intended behavior; code and tests below are the implementation reference.
Changes to this contract require human review, not an autonomous exception.

Only the owned Portfolio has this design authority. The product explorer
compares user value, risk and testability across alternatives. State the old
experience honestly, including when it is working as designed. Define an
observable improvement before implementation: for example, fewer navigation
steps, a legible phone layout or access to previously hidden information.
Compare the same task and viewports before and after. A new selector, a new
color or a personal preference alone is not an acceptance criterion.

## First-time phone visitor

**Can a first-time visitor find a relevant project, understand my contribution
and reach the demo or source easily on a phone?**

Start discovery with a need, not a project name. For example, someone wants
to see how Sid evaluates search results. Open `/` in fresh touch sessions at
390x844 and 320x640. Use the default experience, not a saved layout, a view
parameter, a section link or a preselected app. Follow the cues a visitor can
actually see. Assess three things separately:

- **Find:** Which project fits the need? Record the first useful cue, what
  required scrolling, taps and any wrong turns. Auto-scrolling to a test
  locator does not demonstrate discoverability.
- **Contribution:** What did Sid personally build, improve or maintain?
  Cite readable, supported copy and preserve collaborator credit. A title,
  hover hint or screen-reader description alone is not visible touch guidance.
  If the answer is unclear, say so. Never fill a gap with a new factual claim.
- **Destination:** Follow the visible action to its intended demo **or** source.
  Check the actual project URL or in-app destination. Distinguish a verified
  link target from a remote service that was unavailable or not tested.

Prefer the change that removes the clearest obstacle to this journey. Compare
the same task before and after, including the other two steps. Fewer taps are
not a win if a visitor loses context or accessibility. Browser observations
show what information is available, not what a human understood. A serious
defect can take priority; explain why. Do not force a redesign when the evidence
supports a smaller improvement or no change.

## Maintain the design system

| Concern | Source of truth | Rule |
| --- | --- | --- |
| Base styles | [main.tsx](../src/main.tsx), [journal.css](../src/styles/journal.css) | The entry point loads Journal's base styles, then appearance overrides. Reuse semantic `--paper`, `--ink`, `--muted`, `--link`, and `--line` roles. Do not revive the unimported legacy `global.css` as a second theme system. |
| Appearance | [appearance.css](../src/styles/appearance.css), [appearance.ts](../src/lib/appearance.ts) | Reuse `--cp-*` surface, text, accent, and status tokens and existing view mappings. Preserve Light / Dark / System, pre-render initialization, live updates, and same-origin frame inheritance. Do not recolor third-party frames. |
| View identity | [views](../src/features/views), [os.css](../src/features/views/os/os.css) | Lab OS Modern and Retro intentionally differ in typography, geometry, and decoration. Journal, Search, Forward pass, Training run, and Terminal keep their own visual language. Terminal intentionally remains dark in Light mode. |
| Shared behavior | [components](../src/components), [hooks](../src/hooks), [lib](../src/lib) | Look for existing layouts, navigation, media-query, reduced-motion, and appearance helpers before adding another implementation. Share behavior where it is genuinely shared; do not force unrelated views into a universal component. |

For UI changes:

- Match the surrounding view's typography, spacing, hierarchy, control shapes,
  and interaction states. Reuse its tokens and local patterns before adding a
  literal value. A new token needs a distinct semantic role, not just a new name.
- Keep CSS scoped to the owning view/component. Check shared overrides and
  lazy-loaded stylesheet order. Do not cure layout defects with page-wide
  overflow clipping, blanket `!important`, or layers of competing overrides.
- Preserve semantic elements, accessible names, visible keyboard focus, keyboard
  operation, touch access, and reduced-motion behavior. Check contrast and
  disabled/error/loading states for the affected control.
- Check affected layouts at 320px, 390px, and 1440px, plus any changed breakpoint.
  Check relevant Light/Dark/System and Modern/Retro variants. Embedded apps need
  a narrow window and a maximized/full-page check, not just the outer viewport.
- Use before/after screenshots at matching sizes and states for visual changes.
  Screenshots supplement interaction tests; they are not proof of accessibility.
  Native system fonts vary: compare environment and measured layout before
  treating a screenshot or sandbox-only failure as a product defect.

## Consider the whole codebase before editing

Write a short impact assessment in the proposal, grounded in actual source:

1. **Trace the behavior.** Identify its owner, callers/consumers, shared state,
   styles, routes, and existing tests. Name the other views or apps that could
   change, including the ones not initially showing the defect.
2. **Preserve boundaries.** Routing and shared view state live in
   [App.tsx](../src/app/App.tsx) and
   [SiteViewContext.tsx](../src/features/views/SiteViewContext.tsx).
   Embedded apps must not replace the remembered full-page view or duplicate the
   ticker/view menu. Reuse the existing
   [frame bridge](../src/features/views/os/useFrameBridge.ts) rather than add a
   second navigation/message protocol.
3. **Check compatibility and lifetime.** Preserve saved settings/layouts and
   existing migration behavior. Account for reload, storage failure, nested
   frames, event-listener cleanup, timers, workers, and request cancellation
   where touched. Keep lazy loading and explicit model-download consent.
4. **Compare alternatives.** Explain the direct fix versus a small
   behavior-preserving refactor. Choose the simplest coherent result, not
   automatically the fewest changed lines.
5. **Account for debt.** State what complexity is removed, introduced, or
   deliberately deferred, with concrete examples. "None" needs an explanation
   of why the change uses existing ownership and patterns.

A targeted refactor is appropriate when it removes the defect's underlying
duplication or conflicting ownership, simplifies a directly affected path, and
can be verified across all its consumers. It should leave one implementation,
not old and new implementations behind a permanent compatibility switch.

Do not refactor merely because a file is large, add speculative abstractions,
duplicate derived state, or mix unrelated cleanup into a fix. Do not hide errors
with broad catches, fake success, or silent fallbacks. Preserve legitimate
existing fallback behavior and surface newly introduced failures.

If a sound change requires breaking an accepted user contract, altering this
policy, dependencies or configuration, or exceeding 24 files / 256 KiB
including tests, stop with an
evidence-backed proposal. Do not squeeze a brittle workaround into the limit.
Record necessary deferred work in the same issue/PR with a reason; do not create
an unrelated cleanup backlog.

## Evidence and acceptance

Every factory PR must contain:

- Reproduction and root cause, or intended user outcome and alternatives,
  with an independently written test that fails before and passes after;
  exact commands and observed assertions, not a prediction.
- **Design impact:** reused tokens/components, intentionally unchanged view
  identities, before/after visual evidence when applicable, and affected
  viewport/theme/input states checked. Explain anything not applicable.
- **Codebase impact:** owning code and affected consumers, direct-fix versus
  refactor rationale, compatibility/lifecycle checks, and debt removed,
  introduced, or deferred.
- Passing final worker, script, and full browser suites; explicit limitations.
- Independent review of the integrated diff against this contract, separate
  from the builder and test results. Tie the review to the patch digest; later
  changes invalidate that approval. An unresolved design, architectural, or
  validation concern means a finding, not a claim that the patch is ready.

The factory uses separate test-author and reviewer contexts, but this does not
make model judgments unbiased or certify correctness. Test authors work from
requirements and an unfixed baseline, without the builder's proposed patch.
Factory PRs add new regression files rather than editing accepted tests or
fixtures. Independent CI uses the base commit's guard to enforce that rule,
rerun the new regressions against unfixed source, and check actual candidate
results without skipped tests, expected failures, or retries.

Tests enforce assertions; threat detection examines security concerns. Neither
certifies the completeness of requirements, design consistency, or
maintainability. For any automatic Portfolio change the independent reviewer
must inspect the impact assessment, screenshots/interactions and final diff
and explicitly approve that patch digest. The [delivery controller](software-factory.md#automatic-portfolio-delivery)
requires independent CI and a clean exact-head GitHub review before merging.
Manual proposals, accepted-test migrations and blocked changes still need
a maintainer. Agents have no approval or merge tool.
