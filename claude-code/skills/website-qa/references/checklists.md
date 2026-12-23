# QA checklists

Work one section at a time. Every line ends up in the inventory as `Pass`, `Fail BUG-nnn` or `Not tested: reason`.

## Visual

**Layout:** horizontal scroll · unexpected vertical overflow · elements outside their container or the viewport ·
alignment · uneven spacing and padding · container widths · broken grid, wrong flex wrapping · overlap · wrong section
heights · cut-off content · unintended empty space · jumps while loading · stacking order and z-index · fixed and sticky
positions · borders, backgrounds, section transitions.

**Typography:** fonts that fail to load · wrong weights or sizes · line height · letter spacing · headlines breaking awkwardly ·
clipping · overlap · unreadable sizes · long words and URLs breaking the layout.

**Media:** missing or wrong path · wrong proportions or crop · distorted · blurry at DPR 2-3 · lazy loading that never fires or
fires late · placeholders · wrong `srcset` candidate · layout shift when it arrives.

**Consistency:** brand colours · type scale · buttons · cards · radii · spacing scale · shadows · icon sizes · hover and focus
states · hierarchy.

**Viewport behaviour:** portrait and landscape · browser zoom 80, 100, 125, 150, 200% · short and very tall windows · DPR 1, 2, 3 ·
safe areas and notches (`viewport-fit=cover`, `env(safe-area-inset-*)`) · mobile address bar showing and hiding (`100vh`
against `svh`/`dvh`) · on-screen keyboard open · resizing while the page is open · rotation while a menu or modal is open or an
animation runs · ultrawide: max-widths, stretched media, line length.

## Functional

Each item on its own, with mouse, touch and keyboard where they apply. Record a Playwright trace for each failure.

**Navigation:** logo · main nav · mobile menu (open, close, link tap, `Esc`, outside tap, scroll lock and its release,
resize to desktop while open) · dropdowns · internal links · anchors under a sticky header · footer · back to top ·
back/forward with scroll position · direct URL · refresh on every route · unknown route returns a real 404 status and page.

**Links and buttons:** every CTA, project, social, `mailto:`, `tel:`, download, GitHub, LinkedIn and secondary link.
Check: right destination and action · dead links · placeholder `#`, staging or localhost URLs · buttons that do nothing · wrong
target or missing `rel="noopener"` · loading, disabled, hover and focus states · double-click, rapid clicks, double submission.
Social sites often answer bots with 403/999: open those in the browser before calling them dead.

**Components:** accordions, FAQs · modals, popovers, tooltips · sliders, carousels · tabs · floating controls · sticky and
scroll-triggered elements · play/pause · anything custom. For each: first and last item, open and close repeatedly, two open at
once, state after resize and after back navigation.

**Conversion journeys, desktop and mobile, end to end:** landing → project or service → contact (or product → cart → checkout).
Start from an inner page too, not only the homepage.

## Signature visual and animation

For the 3D character, WebGL, canvas or hero animation named in discovery. Test it alone and as part of the page.

**Look:** right appearance, proportions, position, scale and layer at every size · no clipping or stretching · no overlap with
important content · what shows before it loads.

**Behaviour:** smooth, right timing · scroll, mouse, touch and click interaction · transitions · pause and resume · between
sections · leave and return · tab hidden and visible again (no time jump, no speed-up).

**Mobile (all phone sizes, both orientations):** still animated · touch works and does not block page scroll · does not cover
content, FAQ, forms, floating controls or buttons · does not push sections out of place · smooth under 4-6x CPU throttling ·
rapid scrolling.

**Performance:** load and initialisation time, cold and warm · weight of models, textures, video · slow network · frame times
and long frames · long main-thread tasks · CPU/GPU · memory over repeated navigation and a long session (flat, not climbing) ·
needless re-renders · duplicate listeners · render loop paused when off-screen or hidden · capped pixel ratio · context loss and
recovery · what the user sees when WebGL is missing.

Headless Chrome renders WebGL in software, so its frame rate means nothing. Measure smoothness in a headed browser
and name the GPU.

Allowed optimisations: compressed geometry and textures, lower LOD or DPR on weak devices, lazy init, pausing off-screen,
fewer draw calls. Not allowed: removing it, a static image, no animation on mobile.

## Forms

Local or staging only. Otherwise intercept the request with `page.route()` and test the client side.

**Input:** empty · valid · missing each required field · invalid email and phone, and valid but unusual ones (`+` in email,
international numbers) · very long · special characters and HTML (`<b>x</b>` must come back escaped) · Unicode, RTL, emoji · paste ·
leading and trailing spaces.

**Submission:** double-click and rapid repeats send one request · offline mid-request · timeout · 4xx, 5xx, server validation errors ·
success · reset afterwards · back button after success.

**Experience:** errors are clear, next to the field and announced · focus goes to the first error · entered data survives an error ·
keyboard only · right mobile keyboard (`type`, `inputmode`) · keyboard does not cover the field or submit · autofill
(`autocomplete`) · no iOS zoom on focus (font below 16px).

A success message is not proof. Confirm the backend received the data (request, log, inbox, database) or write
"delivery not verified".

## Edge cases

Try to break it.

| Scenario | Playwright recipe |
|---|---|
| Slow network, slow CPU | `const cdp = await context.newCDPSession(page)` → `Network.emulateNetworkConditions`, `Emulation.setCPUThrottlingRate` (Chromium) |
| Unstable or offline while loading | `context.setOffline(true)` mid-load, then back on; reload |
| Block third parties, images, fonts | `page.route('**/*', r => blocked(r.request()) ? r.abort() : r.continue())` using `resourceType()` or host |
| Failed, slow or malformed API or asset | `route.fulfill({ status: 500 })`, delay before `continue()`, broken JSON, abort the 3D model or main image |
| No JavaScript | `browser.newContext({ javaScriptEnabled: false })` |
| Reduced motion, dark, forced colours | `page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark', forcedColors: 'active' })` |
| Storage or cookies blocked | `addInitScript` that makes `localStorage` access throw; clear cookies mid-flow |
| WebGL missing or lost | init script returning `null` from `getContext('webgl2')`/`('webgl')`; `gl.getExtension('WEBGL_lose_context').loseContext()` |
| Tab in background | real tab switch in a headed browser, or override `document.visibilityState` and dispatch `visibilitychange` |
| Leaks, repeated listeners | mount/unmount or navigate 20 times; compare `Performance.getMetrics` (`JSEventListeners`, `Nodes`, `JSHeapUsedSize`) after `HeapProfiler.collectGarbage` |

Also: refresh during an animation, and many times in a row · leave during a transition · scroll fast up and down · click fast on
every control · several tabs at once · return after several minutes · extreme content (very long titles and words, huge images, 0,
1 and many items) · touch only · keyboard only · navigate while a request is pending (race conditions, updates after unmount) ·
hydration warnings · failed animation start must not take the page with it · 200% zoom together with an open menu or modal.

After each, look for: exceptions · unhandled rejections · dead handlers · layout shift · endless loaders · stuck animation ·
duplicate requests · UI state that contradicts itself.

## Accessibility

WCAG 2.2 AA. The sweep runs axe-core on each page as loaded. Run it again (`@axe-core/playwright`, or inject `axe.min.js`)
with menus, modals and form errors **open**. axe's `incomplete` results need a human look. Automated tools find only part of the
problems and a score of 100 is not conformance, so also do by hand:

- Keyboard: every important action without a mouse; order, visible focus, no trap, focus not hidden behind sticky bars.
- Modals and menus: focus moves in, stays in, returns; `Esc` closes.
- Skip link · landmarks · one `h1`, no skipped levels · `lang` · page titles, also after client-side navigation.
- Names for buttons, links and icons · labels · errors linked to fields · ARIA only where native elements fall short.
- Alt text that says something; decorative `alt=""`; a text alternative for canvas or 3D that carries meaning.
- Contrast in every theme and state, including text over images and animation.
- Targets at least 24×24px, 44 on touch · no information by colour alone · no drag-only action.
- Text at 200%, reflow at 320px · reduced motion · moving content over 5 seconds can be paused.
- Screen reader: read the accessibility tree for structure. That is not a screen reader test; without a real NVDA,
  VoiceOver, TalkBack or Orca pass, write `Not tested`.

## Performance

```bash
npx --yes lighthouse <url> --output=json --output=html --output-path=.qa/baseline/lh-<page>-mobile --chrome-flags="--headless=new" --quiet
```

Add `--preset=desktop` for desktop. Homepage and all important routes, mobile and desktop, production build, median of 3 runs.

| Metric | Target |
|---|---|
| LCP | ≤ 2.5 s |
| INP | ≤ 200 ms |
| CLS | ≤ 0.1 |
| Lighthouse Performance | 95+ |
| Accessibility, Best Practices, SEO | 100 |

- Lab and field are different things. Lighthouse is lab; real Core Web Vitals come from users (CrUX, RUM). Label each number.
- INP is not in a Lighthouse page-load run; TBT is only a proxy. Measure real interactions (`PerformanceObserver` type `event`,
  or DevTools) or take field data.
- Conditions: normal, simulated 4G, slow 4G, slow CPU, mobile emulation, cold and warm cache.
- Inspect: JS and CSS size · unused JS and CSS · images (format, size, LCP image not lazy) · fonts · third parties · main-thread
  blocking and long tasks · animation cost · needless or duplicate requests · lazy loading · caching and compression.
- Never trade functionality, visual quality or the signature visual for a score. A target missed for that reason is explained.

## Cross-browser

Chrome, Firefox, Edge, Safari, Safari on iOS, Chrome on Android; latest stable.

Run the sweep with `--browser firefox` and `--browser webkit`, plus the critical journeys in each engine (Playwright projects).
Report what really ran:

- Playwright WebKit is not Safari, and phone emulation is not a phone. Write "WebKit (Playwright)" and "Android emulation".
- No Mac, iPhone or Android device → Safari, iOS and Android are `Not tested`. Give the user a short script for each device:
  URL, five things to do, what to look for.
- An engine that does not install or start on this machine is `Not tested`, not "same as Chrome".

Look at: newer CSS · WebGL and 3D · font rendering · sticky · viewport units · safe areas · scroll behaviour and momentum ·
touch · native form controls, date inputs · animations and transitions · autoplay rules · `backdrop-filter`.

## Launch basics

Small things that sink a launch. Check the built output and response headers (`curl -sI <url>`), not only the source.
What depends on the live host (HTTPS, redirects, headers, CDN) is `Not tested` on localhost: list it as a post-launch check.

**Indexing:** no leftover `noindex` in the production config, as a meta tag **or** `X-Robots-Tag` header; staging keeps its own ·
`robots.txt` does not block the site or its CSS/JS · sitemap lists live, canonical URLs only · canonicals point to the production
domain · unique title and description per page · redirects from old URLs when replacing a site.

**Sharing and identity:** `og:title`, `og:description`, `og:image`, `twitter:card` per template; the image is an absolute URL, answers 200
and is about 1200×630 · favicon, Apple touch icon, manifest icons load · JSON-LD is valid and matches the visible content.

**Consent and legal:** if consent is required, no non-essential cookie or tracker request **before** it, or after "reject" (check the
network log and cookies) · reject is as easy as accept · the choice persists and can be changed · privacy, cookie and terms
pages exist and are linked. Report what you see; whether it is legally enough is not yours to rule on.

**Analytics:** the right property ID, not a test one · page view fires once per page, also on client-side navigation · conversion
events fire once. On a live site this writes to real reports: block the request and check its payload.

**Security:** HTTPS with a redirect from HTTP · one of `www`/non-`www` redirects to the other · no mixed content · HSTS,
`Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors` or `X-Frame-Options` · `Secure`, `HttpOnly`,
`SameSite` on session cookies · no public source maps unless intended · no secrets or private keys in the JS bundle · `/.env`, `/.git/HEAD`,
backups and debug pages are not reachable. Run `security-scan` when the source is available. Your own or your client's site
only; look, don't exploit. Never copy a found secret into the report: give its location and tell the user to rotate it.

**Leftovers:** lorem ipsum, "test", TODO, placeholder images · staging, localhost or preview URLs in links and assets · debug `console.log` ·
default CMS content or theme credits · wrong phone, email, address, prices or copyright year · test mode still on for payment or
form keys.
