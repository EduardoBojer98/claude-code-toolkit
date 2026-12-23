---
name: website-qa
description: Full QA audit of a whole website before launch or handover, with Playwright, screenshot comparison, axe-core, Lighthouse and DevTools - every route, 25 viewports, visual, functional, forms, signature animation/3D, edge cases, WCAG 2.2 AA, performance, cross-browser - then root-cause fixes, regression and a release-readiness verdict. Use when the user types /website-qa or asks to QA, fully test or check the production readiness of a site. Not for one known bug (debug) or checking a single change.
---

# Website QA

Work as an independent QA team trying to break the site before real users do: extremely critical, evidence only.
Rendering is not proof that something works; test it. Look for the 1% cases: odd viewport combinations, timing,
overlap, engine differences, interactions that fail only under some condition.

## Rules

1. Test every route and every important component, not just the homepage. Passing at 390px says nothing about 375 or 412.
2. Combine automated runs with looking at the screenshots yourself.
3. `Pass` only for what you executed and saw. Never invent results or coverage, never silently skip a route or
   viewport. Not run → `Not tested` + reason.
4. No code changes until the baseline is documented.
5. Fix root causes with the smallest reliable change. No CSS that hides a symptom, no removed features, no rewrites of
   working components, no unneeded dependencies.
6. Keep the design and brand. Read the identity from `DESIGN.md`, tokens and the live pages, and write it at the top of
   the inventory. A design change needs a demonstrated usability or visual defect.
7. **Signature visuals** (3D character, WebGL, canvas, hero animation) are part of the brand. Never remove one, swap
   it for a static image or turn it off on mobile to gain performance. Find the technical cause and optimise that.
   Honouring `prefers-reduced-motion` is not a violation.
8. Never submit test data to production endpoints or real customers. Forms, checkout and other writes: local or
   staging only, with isolated, reversible test data. Only a production URL → block or mock the request, and say so.
9. Never reset, overwrite or discard uncommitted work: run `git status` first and note what was already there.
10. **Three kinds of coverage, never mixed.** 25 viewports in one browser are not 25 devices. Count and report separately:

| Coverage | Is | Is not |
|---|---|---|
| Emulated viewport | size, touch and DPR set in one engine | a device |
| Browser engine | Chromium, Firefox, WebKit actually run | Safari or iOS (Playwright WebKit is neither) |
| Physical device | real phone, tablet or Mac in someone's hand | anything you can do from here: `Not tested` unless the user reports results |

11. **Every visual defect gets evidence**: a screenshot and a bug entry someone else can reproduce. "Looks good" and "passed
    QA" without evidence are not results.

## Scope

- Source available → all steps; don't stop after discovery or a list of recommendations.
- Only a live URL, or the user asked for a report only → steps 1-3 and 5; every fix is a recommendation.
- Ask only for what blocks you: the URL or run command, a staging target for forms, test credentials.

## Tools (use them together)

| Tool | For |
|---|---|
| Playwright | automation, interactions, responsive, engines, traces of failures |
| Playwright screenshot assertions (`toHaveScreenshot`) | visual regression |
| axe-core | automated accessibility, on every template and open state |
| Lighthouse | performance, SEO, best practices, accessibility score |
| Chrome DevTools / CDP | network, CPU throttling, rendering, memory, WebGL |
| The project's own | type check, lint, build, unit and integration tests |

Check what is installed first and use that. HTML validation and a link checker only where they add something. A tool that
can't run → document it and use the best alternative.

## State

Long audits outlive the context window, so write as you go and resume from these files after a compaction.

```bash
mkdir -p .qa docs/qa/evidence && { grep -qxF '.qa/' .git/info/exclude || echo '.qa/' >> .git/info/exclude; }
```

| File | Holds |
|---|---|
| `.qa/routes.txt` | one path per line |
| `.qa/inventory.md` | brand identity, then every item to test: `Untested`, `Pass`, `Fail BUG-nnn`, `Not tested: reason` |
| `.qa/baseline/`, `.qa/after/` | raw sweeps and Lighthouse output; hundreds of images, so they stay out of git |
| `docs/qa/bugs.md` | bug register, each bug written when found (format in [report.md](references/report.md)) |
| `docs/qa/evidence/` | `BUG-nnn-before.png`, `BUG-nnn-after.png`, recordings, traces |
| `docs/QA-REPORT.md` | the final report |

If `.qa/` already holds an unfinished run, ask: resume or start over. Too big for one session → finish the current section,
note the next step in the inventory, and say where it stands.

## 1. Discover

Read the project's `CLAUDE.md`/`AGENTS.md`, manifests and build config. Then write the inventory:

- Framework, dependencies, CSS architecture, real build/test/lint commands, existing tests.
- All routes: router or file structure, sitemap, CMS templates, and a crawl of internal links; include the 404.
  Many pages on one template → every template plus its longest, shortest and emptiest instance; say which were sampled.
- Per page: sections, components, every interactive element, links, CTAs, forms, animations, integrations, third-party scripts.
- Critical journeys, above all from landing to contacting or buying.
- The signature visual, or "none".
- Every breakpoint in the CSS/Tailwind config; risky CSS (`100vh`, `overflow: hidden`, sticky, container queries).

Test a production build served locally when there is one; dev servers distort performance and hydration.

## 2. Baseline

Run the project's own type check, lint, build and tests first and record what already fails. Then the sweep:
`scripts/sweep.mjs` (in this skill's folder) opens each route at the 25 standard viewports, scrolls it, waits for fonts, takes
a full-page screenshot and records horizontal overflow with the offending elements, broken images, console errors, page
exceptions, failed requests and axe-core WCAG A/AA violations.

```bash
node ~/.claude/skills/website-qa/scripts/sweep.mjs http://localhost:3000 .qa/baseline $(cat .qa/routes.txt)
```

- `--browser chrome` (default: installed Google Chrome), `msedge`, `chromium`, `firefox` or `webkit`.
- `--sizes 767x900,768x900,769x900` replaces the standard list. Run it again for ±1px around **every** breakpoint, phone
  landscape (`844x390`, `667x375`), short and tall windows, and zoom: 200% on a 1280×720 laptop is `640x360`,
  150% is `853x480`, 125% is `1024x576`, 80% is `1600x900`.
- `--dpr 2` (or 3) for image sharpness; one phone and one laptop size is enough.
- More than about 5 routes → run it in the background.
- It uses the project's own Playwright and axe-core. If missing, tell the user, then install them outside the project so
  `package.json` stays clean: `npm i --prefix ~/.cache/website-qa playwright axe-core`. Engines other than Chrome/Edge
  also need `~/.cache/website-qa/node_modules/.bin/playwright install firefox webkit`.

A clean sweep only means those six checks passed. **Open the screenshots**: for every route at least 320, 390, 768,
1024, 1440 and 3440, plus every size that was flagged. Judge them against [checklists.md](references/checklists.md) → Visual.
Full-page shots miss sticky, `vh` and scroll-triggered states, so check those live in the browser.

Finish the baseline with Lighthouse (checklists.md → Performance).

## 3. Test

Go through [checklists.md](references/checklists.md) one section at a time and update the inventory after each:

1. Visual
2. Functional
3. Signature visual and animation (skip if none)
4. Forms
5. Edge cases (has Playwright recipes)
6. Accessibility
7. Performance
8. Cross-browser
9. Launch basics

Write each bug to `docs/qa/bugs.md` when you find it, with reproduction steps and evidence. Reproduce it twice before
calling it a bug; one-off failures are logged as intermittent.

| Severity | Meaning |
|---|---|
| **P0 Critical** | site unusable, major security issue, significant data loss, critical function broken |
| **P1 High** | important function broken, major visual defect, critical responsive problem |
| **P2 Medium** | noticeable usability problem, visual inconsistency, function partly broken |
| **P3 Low** | minor visual imperfection, small spacing issue, non-critical improvement |

## 4. Fix, automate, verify

Order: P0, P1, P2, then P3 where practical; by user impact inside a level. Group bugs that share a root cause. Per fix:

1. Prove the cause (`debug` skill), fix it once in the shared code.
2. Re-run the failing check, save the `after` screenshot, compare it with the `before`.
3. Check the neighbouring viewports and the other routes that use that code. Never fix one size by breaking another.

A fix that is not safe, or needs a product, content or brand decision, a new dependency or a third-party change, stays
open with a recommendation.

**Automated suite.** Extend the project's tests; keep them easy to run again. No Playwright in the project → ask once whether to
add `@playwright/test` and `@axe-core/playwright` as dev dependencies; on a no, skip the suite and list it as a limitation.

| Group | Asserts |
|---|---|
| Smoke | every route resolves, no console errors, critical assets load |
| Functional | navigation, CTAs, link destinations, components, form validation and test submission |
| Responsive | no horizontal overflow, no major overlap, critical elements visible at representative sizes |
| Visual | `toHaveScreenshot` per template |
| Accessibility | axe-core, keyboard order, names, focus |

- A test for a fixed bug must fail without the fix. No test that passes without checking behaviour.
- Role, label or test-id selectors; web-first assertions, no fixed timeouts.
- Screenshots: same machine, browser version, viewport and DPR; fonts and images loaded; fixed scroll position; clock and
  animation controlled. Mask only what truly varies, and list each mask: a masked signature visual needs its own test.
- Baseline images made before the fixes contain the bugs. Take the committed ones after the fixes, once you have looked at
  each. Review differences; never run `--update-snapshots` to get to green.

**Final regression.** Full sweep into `.qa/after` in every engine used before, whole test suite, type check, lint, build,
links, Lighthouse again. Compare with the baseline; an unexplained difference is a new bug.

## 5. Report

Write `docs/QA-REPORT.md` from [report.md](references/report.md). Reply with the verdict, bug counts by severity (found, fixed,
open), open P0/P1 items, the three coverage counts, what could not be tested, and the path to the report.

## Done when

- [ ] Every inventory item has a status; nothing is left `Untested`
- [ ] Critical journeys and forms verified on desktop and mobile sizes
- [ ] No open P0/P1 and no critical console errors, or the verdict is NOT READY and says why
- [ ] Every visual bug has a screenshot; every fixed one has before and after
- [ ] Accessibility issues fixed or documented; performance measured before and after
- [ ] Signature visual still animated on desktop and mobile
- [ ] Launch basics checked; what only the live host can show is listed as `Not tested`
- [ ] Full regression run after the last code change
- [ ] `docs/QA-REPORT.md` exists and lists every limitation
