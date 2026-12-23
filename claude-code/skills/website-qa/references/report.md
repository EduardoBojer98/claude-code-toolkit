# Bug and report formats

## Bug (`docs/qa/bugs.md`)

```markdown
### BUG-001 · P1 · <short title>
- **Where:** <route / component>
- **Viewport and input:** <390×844, DPR 3, touch, emulated>
- **Browser:** <engine and version>
- **Reproduce:** 1. … 2. … (or the exact command or test)
- **Expected:** …
- **Actual:** …
- **Evidence:** `evidence/BUG-001-before.png`; <console or network error, exact>
- **Root cause:** `path:line`, … (or "unknown")
- **Recommended fix:** …
- **Status:** Open | Fixed, verified by <check>, `evidence/BUG-001-after.png` | Won't fix: <reason>
```

- A visual bug without a screenshot is not finished. Crop to the defect, but keep enough around it to recognise the place.
- Someone who has never seen the site must be able to reproduce it from the entry alone.
- The same cause on several pages or sizes is one bug that lists them all.
- Screenshots hold no real customer data, tokens or admin screens: `docs/` gets committed.

## Final report (`docs/QA-REPORT.md`)

Numbers come from the inventory, `bugs.md` and the sweep's `results-*.json`, not from memory.

```markdown
# QA report: <site>, <date>
Commit <hash> <+ uncommitted changes>, <build and URL tested>

## A. Executive summary
**Verdict: <one of the three below>.** <two sentences of quality assessment>

| Pages | Components | Bugs found | Fixed | Open P0 / P1 / P2 / P3 |
|---|---|---|---|---|

| Coverage | Count | What |
|---|---|---|
| Emulated viewports | | |
| Browser engines | | |
| Physical devices | 0 unless someone really tested one | |

## B. Responsive matrix
| Viewport | Browser | Routes | Pass / Fail / Investigate | Bugs |

## C. Functional matrix
| Feature | Page | Mouse | Touch | Keyboard | Status |

## D. Visual QA
Each defect with its before and after image.

## E. Accessibility
| WCAG criterion | Issue | Where | Found by (axe / manual) | Resolution |

## F. Performance
| Page | Device | Perf | A11y | BP | SEO | LCP | CLS | TBT or INP | Before → after |
Lab or field, and the conditions.

## G. Browser compatibility
| Browser and version | Real, engine or emulated | Result | Notes |

## H. Signature visual
Desktop, mobile, loading, animation, interaction, remaining issues. (Leave out if there is none.)

## I. Launch basics
| Check | Status | Notes |
Then the post-launch checks: what only the live host can show.

## J. Bug register
| ID | Severity | Where | Root cause | Status |
Details in `qa/bugs.md`.

## K. Coverage and limitations
Passed · failed · not executed · needs a physical device · blocked by missing backend access · could not be verified.
For each gap: why, the risk, and how to close it.

## L. Verdict
<verdict>, with the reasons.
```

| Verdict | When |
|---|---|
| **READY FOR PRODUCTION** | no open P0-P2, critical journeys verified, no serious untested area |
| **READY WITH MINOR ISSUES** | no open P0/P1; open P2/P3 listed; untested areas are low risk |
| **NOT READY FOR PRODUCTION** | any open P0/P1 (an exposed secret and a production `noindex` count), or a critical journey (such as form delivery or checkout) not verified |
