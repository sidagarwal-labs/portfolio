---
applyTo: "**"
excludeAgent: "coding-agent"
---

# Pull request review guidance

These instructions apply when reviewing a pull request in this repository.
Software Factory pull requests are delivered automatically only after an
independent review, so the review must reach a conclusion that can be acted on.

- Reach a decisive verdict on the diff. Don't end with a summary-only "Needs a
  closer look" and no inline comments; such a review can't be acted on.
- Leave each concern as an inline comment on the line it affects. Name the
  behavior at risk and the check or test that would settle it. If no concern
  remains, say so.
- Review the code and tests in the diff rather than claims in the description.
  The Factory may append verified evidence (validation and CI run links) under
  an "Independent review follow-up" heading.
- Know the existing coverage. CI builds the site, runs the script tests and the
  Playwright suite on Chromium, and independently checks that each new
  regression spec fails on the unfixed source. WebKit, Firefox and real devices
  aren't automated. Raise a browser-specific risk only when the diff relies on
  behavior that differs between engines, and name that behavior.
