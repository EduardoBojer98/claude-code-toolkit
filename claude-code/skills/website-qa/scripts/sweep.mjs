#!/usr/bin/env node
// Open every route at every viewport; save a full-page screenshot and record overflow, broken images,
// errors and axe-core violations.
// Usage: sweep.mjs <baseURL> <outDir> [route...] [--browser chrome|msedge|chromium|firefox|webkit] [--sizes 767x900,844x390]
//        [--dpr 2]
// Exit: 0 clean, 1 issues found, 2 could not run.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const VIEWPORTS = [
  ['Small iPhone', 320, 568], ['iPhone SE', 375, 667], ['Standard iPhone', 390, 844], ['iPhone Pro', 393, 852],
  ['Large iPhone', 402, 874], ['iPhone Pro Max', 430, 932], ['Compact Android', 360, 800], ['Standard Android', 384, 854],
  ['Large Android', 412, 915], ['Large Android', 440, 956],
  ['Small tablet portrait', 600, 960], ['iPad Mini portrait', 768, 1024], ['iPad portrait', 820, 1180],
  ['iPad Air landscape', 1180, 820], ['iPad Pro portrait', 1024, 1366], ['iPad Pro landscape', 1366, 1024],
  ['Small laptop', 1024, 768], ['Standard laptop', 1280, 720], ['Laptop', 1366, 768], ['Laptop', 1440, 900],
  ['Desktop', 1536, 864], ['Desktop', 1600, 900], ['Large desktop', 1920, 1080], ['Ultrawide', 2560, 1080],
  ['Ultrawide', 3440, 1440],
].map(([name, width, height], i) => ({ name, width, height, touch: i < 16 }));
const WORKERS = 4;

const die = (msg) => { console.error(msg); process.exit(2); };

// From the project first, then from the install outside it.
function find(names, use) {
  for (const dir of [process.cwd(), join(homedir(), '.cache/website-qa')]) {
    const require = createRequire(join(dir, 'x.js'));
    for (const name of names) {
      try { return use(require, name); } catch { /* try the next one */ }
    }
  }
}

// Runs in the page.
function inspect(width) {
  const root = document.documentElement;
  const label = (el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '')
    + [...el.classList].slice(0, 3).map((c) => `.${c}`).join('');
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowX !== 'visible') return true;
    }
    return false;
  };
  const overflow = root.scrollWidth > width + 1 ? {
    scrollWidth: root.scrollWidth,
    masked: [root, document.body].some((el) => ['hidden', 'clip'].includes(getComputedStyle(el).overflowX)),
    elements: [...document.body.querySelectorAll('*')]
      .filter((el) => el.getBoundingClientRect().right > width + 1 && !clipped(el)).slice(0, 5).map(label),
  } : null;
  const brokenImages = [...document.images].filter((i) => i.complete && !i.naturalWidth).map((i) => i.currentSrc || i.src || label(i));
  return { overflow, brokenImages };
}

async function check(context, url, vp, shot, axe) {
  const r = { url, viewport: `${vp.width}x${vp.height}`, device: vp.name, errors: [], failedRequests: [], screenshot: shot };
  const page = await context.newPage();
  page.on('pageerror', (e) => r.errors.push(`exception: ${e.message}`));
  page.on('console', (m) => {
    // Failed resources are recorded below, with their URL.
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) r.errors.push(m.text());
  });
  page.on('requestfailed', (q) => {
    const why = q.failure()?.errorText ?? '';
    if (!/ABORTED/i.test(why)) r.failedRequests.push(`${why} ${q.url()}`);
  });
  page.on('response', (s) => { if (s.status() >= 400) r.failedRequests.push(`${s.status()} ${s.url()}`); });
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    // Scroll through once so lazy content loads. shortcut: 60 screens max, raise it for longer pages.
    await page.evaluate(async () => {
      for (let i = 0; i < 60 && scrollY + innerHeight < document.documentElement.scrollHeight - 1; i++) {
        scrollBy({ top: innerHeight, behavior: 'instant' });
        await new Promise((done) => setTimeout(done, 100));
      }
      scrollTo({ top: 0, behavior: 'instant' });
    });
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    await page.waitForTimeout(800);
    Object.assign(r, await page.evaluate(inspect, vp.width));
    await page.screenshot({ path: shot, fullPage: true });
    if (axe) {
      await page.evaluate(axe);
      r.axe = await page.evaluate(async () => (await window.axe.run({
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
      })).violations.map((v) => ({ id: v.id, impact: v.impact, help: v.helpUrl, nodes: v.nodes.map((n) => n.target.join(' ')) })));
    }
  } catch (e) {
    r.errors.push(`sweep: ${e.message.split('\n')[0]}`);
  }
  await page.close();
  r.ok = !r.overflow && !r.brokenImages?.length && !r.errors.length && !r.failedRequests.length && !r.axe?.length;
  return r;
}

let args;
try {
  args = parseArgs({ allowPositionals: true, options: { browser: { type: 'string', default: 'chrome' }, sizes: { type: 'string' }, dpr: { type: 'string', default: '1' } } });
} catch (e) { die(e.message); }
const { values, positionals: [base, out, ...routes] } = args;
if (!out || !URL.canParse(base)) die('Usage: sweep.mjs <baseURL> <outDir> [route...] [--browser name] [--sizes WxH,WxH] [--dpr N]');
const dpr = Number(values.dpr);
if (!(dpr > 0)) die(`Bad --dpr "${values.dpr}"`);
if (!routes.length) routes.push('/');

const viewports = values.sizes ? values.sizes.split(',').map((s) => {
  const [, w, h] = s.trim().match(/^(\d+)x(\d+)$/) ?? die(`Bad size "${s}", expected WxH`);
  return { name: 'custom', width: +w, height: +h, touch: Math.min(w, h) < 600 };
}) : VIEWPORTS;

const pw = find(['playwright', '@playwright/test', 'playwright-core'], (require, name) => require(name))
  ?? die('Playwright not found. Run: npm i --prefix ~/.cache/website-qa playwright axe-core');
const axe = find(['axe-core/axe.min.js'], (require, name) => readFileSync(require.resolve(name), 'utf8'));
const channel = ['chrome', 'msedge'].includes(values.browser) ? values.browser : undefined;
const engine = pw[channel ? 'chromium' : values.browser] ?? die(`Unknown browser "${values.browser}"`);
const browser = await engine.launch({ channel }).catch((e) => die(`${values.browser} did not start: ${e.message}`));
mkdirSync(out, { recursive: true });

const suffix = dpr === 1 ? '' : `@${dpr}x`;
const results = [];
const queue = [...viewports];
await Promise.all(Array.from({ length: WORKERS }, async () => {
  for (let vp; (vp = queue.shift());) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: dpr,
      hasTouch: vp.touch,
      ...(values.browser !== 'firefox' && { isMobile: vp.touch }), // Firefox has no isMobile
    });
    for (const [i, route] of routes.entries()) {
      const slug = `${String(i + 1).padStart(2, '0')}-${route.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'home'}`;
      const shot = join(out, `${slug}__${vp.width}x${vp.height}__${values.browser}${suffix}.png`);
      results.push(await check(context, new URL(route, base).href, vp, shot, axe));
    }
    await context.close();
  }
}));
const version = browser.version();
await browser.close();

// One file per run, so a breakpoint or Firefox run does not overwrite the standard one.
const file = join(out, `results-${values.browser}${values.sizes ? `-${values.sizes.replace(/[^\dx]+/g, '_').slice(0, 80)}` : ''}${suffix}.json`);
writeFileSync(file, JSON.stringify({ base, browser: values.browser, version, dpr, axe: Boolean(axe), date: new Date().toISOString(), results }, null, 2));
const bad = results.filter((r) => !r.ok);
for (const r of bad) {
  console.log(`FAIL ${r.viewport} ${r.url}`);
  if (r.overflow) console.log(`  overflow ${r.overflow.scrollWidth}px${r.overflow.masked ? ' (masked by overflow-x)' : ''}: ${r.overflow.elements.join(', ')}`);
  if (r.axe?.length) console.log(`  axe: ${r.axe.map((v) => `${v.id} (${v.impact}, ${v.nodes.length})`).join(', ')}`);
  for (const k of ['brokenImages', 'errors', 'failedRequests']) {
    const unique = [...new Set(r[k] ?? [])];
    if (unique.length) console.log(`  ${k}: ${unique.slice(0, 3).join(' | ')}${unique.length > 3 ? ` (+${unique.length - 3})` : ''}`);
  }
}
console.log(`${results.length - bad.length}/${results.length} clean, ${values.browser} ${version}. Details: ${file}`);
if (!axe) console.log('axe-core NOT run (not installed): npm i --prefix ~/.cache/website-qa playwright axe-core');
process.exit(bad.length ? 1 : 0);
