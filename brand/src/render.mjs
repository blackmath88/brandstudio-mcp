// The one renderer: validated brief → HTML (template.mjs, kit-driven) → headless Chromium → PNG + manifest.
// Shared by CLI, MCP and the studio. Offline (CSP + request blocking + offline context),
// fixed viewport/DPR, waits for fonts, one render at a time, timeout, temporary profile removed.
// Every manifest records the kit that produced it, so a render can never silently inherit
// another brand's identity.
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir, platform, release } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { validateBrief } from './kit.mjs';
import { FORMATS, SCALES, BRIEF_SCHEMA_VERSION, FORMAT_REGISTRY } from './schema.mjs';
import { renderHtml, TEMPLATES } from './template.mjs';
import { ROOT } from './paths.mjs';

export const RENDERER_VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
export const RENDER_LIMITS = { timeoutMs: 60_000, maxPixels: 6_000_000, concurrency: 1 };
export const MANIFEST_FORMAT = 'brandstudio/render-manifest';

let queue = Promise.resolve();
/* One render at a time: Chromium is the expensive part. */
export function exclusive(fn) { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; }

const diag = (code, path, message, severity = 'error') => ({ code, path, severity, message });

/* Layout checks inside the page: every text box inside the card, no overlaps, no clipped text. */
export const CHECK = (doc = document) => {
  const card = doc.querySelector('.card').getBoundingClientRect();
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
  const els = Object.fromEntries([...doc.querySelectorAll('[data-check]')].map((el) => [el.dataset.check, el]));
  const boxes = Object.fromEntries(Object.entries(els).map(([k, el]) => [k, box(el)]));
  const issues = [];
  for (const [k, b] of Object.entries(boxes)) {
    if (b.x < card.x - 0.5 || b.y < card.y - 0.5 || b.right > card.right + 0.5 || b.bottom > card.bottom + 0.5) issues.push({ code: 'overflow', path: k, message: `${k} extends outside the card.` });
    const el = els[k];
    if (el.scrollWidth > el.clientWidth + 1 && k !== 'plate') issues.push({ code: 'overflow', path: k, message: `${k} is wider than its box (a word is too long).` });
  }
  const text = ['kicker', 'headline', 'subhead', 'footer', 'logo'].filter((k) => boxes[k]);
  for (let i = 0; i < text.length; i++) for (let j = i + 1; j < text.length; j++) {
    const a = boxes[text[i]], b = boxes[text[j]];
    if (a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom) issues.push({ code: 'overlap', path: `${text[i]}+${text[j]}`, message: `${text[i]} overlaps ${text[j]}.` });
  }
  for (const k of text) {
    const p = boxes.plate, b = boxes[k];
    if (p && b.x < p.right && p.x < b.right && b.y < p.bottom && p.y < b.bottom) issues.push({ code: 'overlap', path: `${k}+plate`, message: `${k} overlaps the image plate.` });
  }
  if (boxes.hero && boxes.plate) {
    const h = boxes.hero, p = boxes.plate, pad = 24;
    if (h.x < p.x + pad || h.right > p.right - pad || h.y < p.y + pad || h.bottom > p.bottom - pad) issues.push({ code: 'overflow', path: 'hero', message: 'The image is too large for its plate.' });
  }
  if (boxes.plate && boxes.plate.h < 0.3 * card.height && doc.body.clientWidth < 1100) issues.push({ code: 'overflow', path: 'plate', message: 'Text leaves too little room for the image plate; shorten headline or subhead.' });
  const fontsLoaded = [...doc.fonts].map((f) => `${f.family}:${f.weight}:${f.status}`);
  return { issues, boxes, fontsLoaded };
};

export const kitSummary = (kit) => kit.manifest && ({
  id: kit.id, name: kit.manifest.name, version: kit.manifest.version ?? null,
  status: kit.manifest.status ?? 'custom', manifestVersion: kit.manifest.manifestVersion,
  sha256: kit.sha256, canonRevision: kit.manifest.canon?.revision ?? null,
});

export function manifestBase(kit, extra = {}) {
  return {
    format: MANIFEST_FORMAT, manifestVersion: 2,
    briefSchemaVersion: BRIEF_SCHEMA_VERSION,
    rendererVersion: RENDERER_VERSION,
    kit: kitSummary(kit),
    ...extra,
  };
}

/**
 * renderBrief(input, { kit, scale, timeoutMs }) → { ok, manifest, png?, html? }
 * The kit is bound by the caller (CLI --kit / MCP server select_kit), never by the brief.
 * Invalid input or a not-ready kit never starts a browser.
 */
export async function renderBrief(input, { kit, scale: scaleOpt, timeoutMs } = {}) {
  if (!kit) return { ok: false, manifest: { format: MANIFEST_FORMAT, manifestVersion: 2, ok: false, stage: 'kit', diagnostics: [diag('no-kit', '', 'No kit bound.')] } };
  if (!kit.ready) return { ok: false, manifest: manifestBase(kit, { ok: false, stage: 'kit', diagnostics: [...kit.diagnostics, diag('kit-not-ready', '', `Kit "${kit.id}" is not ready; renders are refused until its pack validates.`)] }) };
  const v = validateBrief(input, kit);
  if (!v.ok) return { ok: false, manifest: manifestBase(kit, { ok: false, stage: 'validate', diagnostics: v.diagnostics }) };
  const brief = v.brief;
  const scale = scaleOpt ?? brief.scale ?? 2;
  const { width, height } = FORMATS[brief.format];
  if (!SCALES.includes(scale)) return { ok: false, manifest: manifestBase(kit, { ok: false, stage: 'options', diagnostics: [diag('scale', 'scale', 'Scale must be 1 or 2.')] }) };
  if (width * height * scale * scale > RENDER_LIMITS.maxPixels) return { ok: false, manifest: manifestBase(kit, { ok: false, stage: 'options', diagnostics: [diag('too-large', 'scale', `Output would exceed ${RENDER_LIMITS.maxPixels} pixels.`)] }) };
  const html = renderHtml(brief, kit);
  return exclusive(() => shoot(kit, brief, html, { width, height, scale, timeoutMs: Math.min(timeoutMs ?? RENDER_LIMITS.timeoutMs, RENDER_LIMITS.timeoutMs) }));
}

async function shoot(kit, brief, html, { width, height, scale, timeoutMs }) {
  const started = Date.now();
  const profile = mkdtempSync(join(tmpdir(), 'bw-brand-profile-'));
  let context = null, launching = null, timer = null;
  const blocked = [];
  try {
    const work = (async () => {
      launching = chromium.launchPersistentContext(profile, {
        headless: true, channel: 'chromium', viewport: { width, height }, deviceScaleFactor: scale, offline: true,
        colorScheme: 'light', locale: 'en-GB', timezoneId: 'UTC',
        // Full Chromium in new-headless mode (channel 'chromium', build 1243 pinned by playwright-core
        // 1.63.0) reproduces the approved goldens; headless-shell drifts text by ~0.5px/char.
        // Playwright's default flags; no sandbox changes.
      });
      context = await launching;
      await context.route('**/*', (route) => { blocked.push(route.request().url().slice(0, 120)); return route.abort('blockedbyclient'); });
      const page = context.pages()[0] ?? await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(e.message));
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const check = await page.evaluate(CHECK);
      const png = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height }, animations: 'disabled' });
      const browserVersion = context.browser()?.version() ?? null;
      return { check, png, pageErrors, browserVersion };
    })();
    const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error(`Render took longer than ${timeoutMs} ms and was stopped.`), { code: 'timeout' })), timeoutMs); });
    const { check, png, pageErrors, browserVersion } = await Promise.race([work, timeout]);
    work.catch(() => {});
    const diagnostics = [
      ...check.issues.map((i) => diag(i.code, i.path, i.message)),
      ...pageErrors.map((m) => diag('page-error', '', m)),
      ...blocked.map((u) => diag('blocked-request', '', `Blocked outbound request ${u}`)),
      ...check.fontsLoaded.filter((f) => !f.endsWith(':loaded')).map((f) => diag('font', '', `Font not loaded: ${f}`)),
    ];
    const ok = !diagnostics.some((d) => d.severity === 'error');
    const fontInfo = kit.fonts.map((f) => ({ family: f.family, weight: f.weight ?? null, weights: f.weights ?? null, variable: Boolean(f.variable), file: f.file, sha256: f.sha256, matchesKit: f.matches }));
    const assetIds = [...brief.assets.hero, ...(brief.assets.corner ? [brief.assets.corner] : [])];
    const manifest = manifestBase(kit, {
      ok, stage: ok ? 'done' : 'layout',
      template: { id: brief.templateId, version: TEMPLATES[brief.templateId].version },
      format: brief.format, formatLabel: FORMAT_REGISTRY[brief.format].label, channel: FORMAT_REGISTRY[brief.format].channel,
      width: width * scale, height: height * scale, cssWidth: width, cssHeight: height, scale,
      browser: { engine: 'chromium', version: browserVersion, driver: 'playwright-core@1.63.0', mode: 'new-headless (channel chromium)', os: `${platform()} ${release()}` },
      fonts: fontInfo,
      assets: assetIds.map((id) => ({ id, source: kit.assets.get(id).source, sha256: createHash('sha256').update(kit.assets.get(id).svg()).digest('hex') })),
      fontsLoaded: check.fontsLoaded,
      layout: check.boxes,
      alt: brief.alt,
      article: brief.article ?? null,
      sample: brief.sample === true,
      briefSha256: createHash('sha256').update(JSON.stringify(brief)).digest('hex'),
      output: ok ? { mimeType: 'image/png', bytes: png.length, sha256: createHash('sha256').update(png).digest('hex') } : null,
      durationMs: Date.now() - started,
      diagnostics,
    });
    return ok ? { ok, manifest, png, html, brief } : { ok, manifest };
  } catch (e) {
    return { ok: false, manifest: manifestBase(kit, { ok: false, stage: 'render', durationMs: Date.now() - started, diagnostics: [diag(e.code === 'timeout' ? 'timeout' : 'render', '', e.message)] }) };
  } finally {
    clearTimeout(timer);
    // A timeout can fire while Chromium is still starting: wait for it, then close it, so the
    // next queued render never runs alongside an orphaned browser.
    if (!context && launching) context = await launching.catch(() => null);
    if (context) await context.close().catch(() => {});
    rmSync(profile, { recursive: true, force: true });
  }
}

export const newRenderId = () => 'r-' + randomBytes(8).toString('hex');
