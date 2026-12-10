import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateBriefShape, LIMITS, FORMATS, FORMAT_REGISTRY, FORMAT_IDS } from '../src/schema.mjs';
import { renderHtml, escapeHtml, TEMPLATES } from '../src/template.mjs';
import { createStore } from '../src/store.mjs';
import { getKit, listKits, listKitIds, resolveKitId, validateBrief, validateKitPack, initKit, listSpecimens, getSpecimen, clearKitCache } from '../src/kit.mjs';
import { renderBrief } from '../src/render.mjs';
import { ROOT, WEBSITE } from '../src/paths.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const fixture = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/generic.json'), 'utf8'));

const northlight = await getKit('northlight');
const bridgework = await getKit('bridge-work');
const example = (kit, n) => getSpecimen(kit, n);

test('kits: bundled demo kit is ready from a clean clone; bridge-work is a reference kit gated on its licensed fonts', async () => {
  const kits = await listKits();
  const byId = Object.fromEntries(kits.map((k) => [k.id, k]));
  assert.ok(byId.northlight, 'northlight kit present');
  assert.equal(byId.northlight.ready, true, JSON.stringify(byId.northlight.diagnostics));
  assert.equal(byId.northlight.status, 'demo');
  assert.ok(byId['bridge-work'], 'bridge-work reference kit preserved');
  assert.equal(byId['bridge-work'].status, 'reference');
  // In a clean clone the licensed WOFF2 files are absent: the kit must say so clearly.
  const fontDiag = byId['bridge-work'].diagnostics.filter((d) => d.code === 'missing-font');
  assert.equal(fontDiag.length, 5, 'five external fonts reported missing');
  if (!existsSync(join(WEBSITE, 'public/fonts/Switzer-Regular.woff2'))) assert.equal(byId['bridge-work'].ready, false);
  assert.equal(await resolveKitId(), 'northlight', 'default kit is the bundled fictional brand');
  const unknown = await getKit('nope');
  assert.equal(unknown.ready, false);
  assert.equal(unknown.diagnostics[0].code, 'unknown-kit');
});

test('kit manifests: versioned, hashed, licensed; bundled fonts match their recorded sha256', async () => {
  for (const id of listKitIds()) {
    const k = await getKit(id);
    assert.equal(k.manifest.format, 'brandstudio/kit');
    assert.equal(k.manifest.manifestVersion, 1);
    assert.ok(k.manifest.version, `${id} has a version`);
    assert.match(k.sha256, /^[0-9a-f]{64}$/);
    for (const f of k.fonts) if (f.present) assert.equal(f.sha256, f.expected, `${id} ${f.file}`);
    for (const f of k.manifest.fonts) assert.ok(f.license, `${id} font license declared`);
  }
  const nl = await getKit('northlight');
  assert.equal(nl.fonts.filter((f) => f.bundled).length, 2);
  assert.ok(nl.manifest.notices.length >= 1 && existsSync(join(nl.dir, 'fonts/OFL.txt')), 'OFL notice bundled');
});

test('all specimens of every kit validate against their own kit', async () => {
  for (const id of listKitIds()) {
    const k = await getKit(id);
    const names = listSpecimens(k);
    assert.ok(names.length >= 1, `${id} has specimens`);
    for (const n of names) assert.equal(validateBrief(example(k, n), k).ok, true, `${id}/${n}`);
  }
  assert.equal(validateBrief(fixture, northlight).ok, true, 'generic fixture validates against northlight');
});

test('format registry: LinkedIn portrait + landscape and generic square, with limits and template compatibility', () => {
  assert.deepEqual(FORMAT_IDS.sort(), ['landscape', 'portrait', 'square']);
  assert.deepEqual(FORMATS.portrait, { width: 1080, height: 1350 });
  assert.deepEqual(FORMATS.landscape, { width: 1200, height: 627 });
  assert.deepEqual(FORMATS.square, { width: 1200, height: 1200 });
  for (const f of Object.values(FORMAT_REGISTRY)) {
    assert.ok(f.channel && f.label && f.use && f.textRequirements.alt, f.id);
    assert.ok(f.templates.includes('editorial-card'));
    assert.ok(TEMPLATES['editorial-card'].formats.includes(f.id));
  }
});

test('limits are enforced, never truncated', () => {
  const b = example(northlight, 'linkedin-launch');
  const cases = {
    kicker: { ...b, kicker: 'k'.repeat(LIMITS.kicker + 1) },
    headline: { ...b, headline: 'h'.repeat(LIMITS.headline + 1) },
    footer: { ...b, footer: 'f'.repeat(LIMITS.footer + 1) },
    alt: { ...b, alt: 'a'.repeat(LIMITS.alt + 1) },
    subhead: { ...b, subhead: [{ text: 's'.repeat(200) }, { text: 's'.repeat(41) }] },
    spans: { ...b, subhead: Array.from({ length: 17 }, () => ({ text: 'x' })) },
    hero: { ...b, assets: { hero: ['core.spark', 'core.wave', 'core.compass', 'core.badge'] } },
    format: { ...b, format: 'banner' },
  };
  for (const [k, brief] of Object.entries(cases)) {
    const v = validateBrief(brief, northlight);
    assert.equal(v.ok, false, k);
    assert.ok(v.diagnostics.length > 0, k);
    assert.equal(v.brief, undefined);
  }
  assert.equal(validateBrief({ ...b, alt: 'x'.repeat(40_000) }, northlight).diagnostics[0].code, 'request-too-large');
  assert.equal(validateBriefShape('{not json').diagnostics[0].code, 'json');
});

test('control characters and line breaks are rejected', () => {
  const b = example(northlight, 'linkedin-launch');
  for (const s of ['a\nb', 'a\u0000b', 'a\u2028b']) assert.equal(validateBrief({ ...b, headline: s }, northlight).ok, false);
});

test('assets are kit-scoped: allowlist only, roles enforced, no URLs or paths', () => {
  const b = example(northlight, 'linkedin-launch');
  const codes = (assets) => validateBrief({ ...b, assets }, northlight).diagnostics.map((d) => d.code);
  assert.deepEqual(codes({ hero: ['core.nope'] }), ['unknown-asset']);
  assert.deepEqual(codes({ hero: ['picto.check'] }), ['unknown-asset'], 'bridge-work assets are not in northlight');
  assert.ok(codes({ hero: ['https://evil.example/a.svg'] }).includes('schema'));
  assert.ok(codes({ hero: ['../../etc/passwd'] }).includes('schema'));
  assert.ok(codes({ hero: ['file:///etc/passwd'] }).includes('schema'));
  assert.deepEqual(codes({ hero: ['core.badge'] }), ['asset-role'], 'corner-only asset as hero');
  assert.deepEqual(codes({ hero: ['core.spark'], corner: 'core.compass' }), ['asset-role'], 'hero-only asset as corner');
  // bridge-work roles still work in its own kit
  const bw = example(bridgework, 'trust-landscape');
  assert.deepEqual(validateBrief({ ...bw, assets: { hero: ['picto.check'], corner: 'picto.check' } }, bridgework).diagnostics.map((d) => d.code), ['asset-role']);
  assert.deepEqual(validateBrief({ ...bw, assets: { hero: ['picto.check', 'trust.buddy'] } }, bridgework).diagnostics.map((d) => d.code), ['mixed-hero']);
  assert.equal(validateBrief(bw, bridgework).ok, true);
});

test('kit binding: theme and template are checked against the active kit, not hardcoded', () => {
  const b = example(northlight, 'linkedin-launch');
  assert.equal(validateBrief({ ...b, theme: 'dark' }, northlight).ok, false);
  assert.equal(validateBrief({ ...b, templateId: 'poster' }, northlight).diagnostics[0].code, 'unknown-template');
});

test('typed text is escaped; no caller markup, CSS or scripts reach the page; identity comes from the kit', () => {
  const b = { ...example(northlight, 'linkedin-launch'), headline: '<script>alert(1)</script>', kicker: '"><img src=x onerror=1>', subhead: [{ text: '</p><style>body{background:url(http://x)}</style>', emphasis: true }] };
  const v = validateBrief(b, northlight);
  assert.equal(v.ok, true);
  const html = renderHtml(v.brief, northlight);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<style>body{background:url(http'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.ok(!/https?:\/\//.test(html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '').replace(/url\(http:\/\/x\)/g, '')), 'no remote resources in the template');
  assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  // identity is injected from the kit manifest, not hardcoded
  assert.ok(html.includes('northlight*') && html.includes('#0f766e'), 'northlight wordmark/palette present');
  assert.ok(!html.includes('bridge · work'), 'no bridge-work identity leaks into the northlight card');
  const bwHtml = renderHtml(validateBrief(example(bridgework, 'trust-landscape'), bridgework).brief, bridgework);
  assert.ok(bwHtml.includes('bridge · work') && bwHtml.includes('#ad3a3b'));
  assert.ok(!bwHtml.includes('northlight*'));
  // unknown fields are stripped by the schema and never rendered
  const extra = validateBrief({ ...example(northlight, 'linkedin-launch'), css: 'body{display:none}', html: '<b>x</b>' }, northlight);
  assert.equal(extra.ok, true);
  assert.equal(extra.brief.css, undefined);
});

test('SAMPLE briefs are visibly labelled', () => {
  const v = validateBrief(example(northlight, 'linkedin-launch'), northlight);
  assert.ok(renderHtml(v.brief, northlight).includes('SAMPLE · NOT APPROVED'));
});

test('bridge-work canon: vendored files match the pinned design-system hashes (divergence detection)', () => {
  for (const [rel, v] of Object.entries(bridgework.manifest.canon.vendored)) {
    assert.equal(sha(readFileSync(join(WEBSITE, rel))), v.sha256, `${rel} changed since canon ${bridgework.manifest.canon.revision.slice(0, 7)}; reconcile and update kits/bridge-work/kit.json`);
  }
});

const luminance = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
test('every ready kit: surface text contrast on paper/plate meets WCAG AA', async () => {
  for (const id of listKitIds()) {
    const k = await getKit(id);
    if (!k.ready) continue;
    const c = k.manifest.colors.surface;
    assert.ok(contrast(c.ink, c.paper) >= 4.5, `${id} ink/paper ${contrast(c.ink, c.paper).toFixed(2)}`);
    assert.ok(contrast(c.muted, c.paper) >= 4.5, `${id} muted/paper ${contrast(c.muted, c.paper).toFixed(2)}`);
    assert.ok(contrast(c.kicker, c.paper) >= 4.5, `${id} kicker/paper ${contrast(c.kicker, c.paper).toFixed(2)}`);
    assert.ok(contrast(c.kicker, c.plate) >= 4.5, `${id} kicker/plate (sample label) ${contrast(c.kicker, c.plate).toFixed(2)}`);
  }
});

test('BYOB onboarding: init from an authorised folder, validate the pack, register, render', async () => {
  const extra = mkdtempSync(join(tmpdir(), 'bw-kits-'));
  process.env.BW_KITS_DIR = extra;
  clearKitCache();
  try {
    // without a license the folder is refused
    const bad = mkdtempSync(join(tmpdir(), 'bw-src-'));
    mkdirSync(join(bad, 'fonts')); writeFileSync(join(bad, 'fonts/x.woff2'), 'x');
    mkdirSync(join(bad, 'assets/hero'), { recursive: true }); writeFileSync(join(bad, 'assets/hero/a.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>');
    const refused = await initKit({ from: bad, id: 'nolics' });
    assert.equal(refused.ok, false);
    assert.equal(refused.diagnostics[0].code, 'license');
    rmSync(bad, { recursive: true, force: true });

    const r = await initKit({ from: join(ROOT, 'examples/byob-starter'), id: 'testkit' });
    assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
    assert.ok(existsSync(join(extra, 'testkit/kit.json')));
    const v = await validateKitPack('testkit');
    assert.equal(v.ok, true, JSON.stringify(v.diagnostics));
    const k = await getKit('testkit');
    assert.equal(k.ready, true);
    assert.ok(k.assets.has('core.compass') && k.assets.has('core.badge'));
    assert.equal(k.assets.get('core.compass').roles[0], 'hero');
    assert.equal(k.assets.get('core.badge').roles[0], 'corner');
    assert.equal(k.fonts.length, 2);
    assert.ok(k.fonts.every((f) => f.present && f.matches));
    // the same brief validates under both kits (shared asset ids)
    const brief = example(northlight, 'linkedin-launch');
    assert.equal(validateBrief(brief, northlight).ok, true);
    assert.equal(validateBrief(brief, k).ok, true);
    // duplicate init without --force is refused
    const again = await initKit({ from: join(ROOT, 'examples/byob-starter'), id: 'testkit' });
    assert.equal(again.ok, false);
    assert.equal(again.diagnostics[0].code, 'exists');
    // a broken pack is reported, not registered silently
    writeFileSync(join(extra, 'testkit/kit.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(extra, 'testkit/kit.json'), 'utf8')), wordmark: '' }));
    clearKitCache();
    const v2 = await validateKitPack('testkit');
    assert.equal(v2.ok, false);
    assert.ok(v2.diagnostics.some((d) => d.code === 'wordmark'));
  } finally {
    delete process.env.BW_KITS_DIR;
    clearKitCache();
    rmSync(extra, { recursive: true, force: true });
  }
});

test('renderer: clean-clone render under the demo kit; reference kit refused while its fonts are absent', async () => {
  const brief = example(northlight, 'linkedin-launch');
  const r = await renderBrief(brief, { kit: northlight, scale: 1 });
  assert.equal(r.ok, true, JSON.stringify(r.manifest.diagnostics));
  assert.equal(r.png.subarray(1, 4).toString(), 'PNG');
  assert.equal(r.manifest.width, 1080); assert.equal(r.manifest.height, 1350);
  assert.equal(r.manifest.kit.id, 'northlight');
  assert.match(r.manifest.kit.sha256, /^[0-9a-f]{64}$/);
  assert.ok(r.manifest.fonts.every((f) => f.matchesKit), 'fonts match kit hashes');
  assert.ok(r.manifest.fontsLoaded.every((f) => f.endsWith(':loaded')), JSON.stringify(r.manifest.fontsLoaded));
  assert.equal(r.manifest.diagnostics.length, 0);
  assert.equal(r.manifest.format, 'portrait');
  // square format renders too
  const sq = await renderBrief(example(northlight, 'square-teaser'), { kit: northlight, scale: 1 });
  assert.equal(sq.ok, true, JSON.stringify(sq.manifest.diagnostics));
  assert.equal(sq.manifest.width, 1200); assert.equal(sq.manifest.height, 1200);
  // the reference kit never starts a browser until its licensed fonts are supplied
  const refused = await renderBrief(example(bridgework, 'trust-landscape'), { kit: bridgework, scale: 1 });
  assert.equal(refused.ok, false);
  assert.equal(refused.manifest.stage, 'kit');
  assert.ok(refused.manifest.diagnostics.some((d) => d.code === 'kit-not-ready'));
  // layout overflow is diagnosed, never truncated
  const over = await renderBrief({ ...brief, headline: 'Supercalifragilisticexpialidocious-unbreakable-word-that-overflows' }, { kit: northlight, scale: 1 });
  assert.equal(over.ok, false);
  assert.equal(over.manifest.stage, 'layout');
  assert.ok(over.manifest.diagnostics.some((d) => d.code === 'overflow'));
  // repeated renders on the pinned environment are pixel-identical
  const a = await renderBrief(brief, { kit: northlight, scale: 1 });
  const b = await renderBrief(brief, { kit: northlight, scale: 1 });
  assert.equal(a.manifest.output.sha256, b.manifest.output.sha256, 'deterministic render');
});

test('store: opaque ids, enumerated variants, expiry, caps, traversal and symlinks', () => {
  const root = mkdtempSync(join(tmpdir(), 'bw-store-test-'));
  let t = Date.parse('2026-12-07T10:00:00Z');
  const store = createStore({ root, now: () => t, limits: { ttlMs: 1000, maxRenders: 3, maxBytes: 10_000 } });
  const result = { png: Buffer.from('\x89PNG fake'), brief: { a: 1 }, manifest: { ok: true } };
  const a = store.save(result);
  assert.match(a.renderId, /^r-[0-9a-f]{16}$/);
  assert.equal(store.get(a.renderId, 'png').data.toString(), '\x89PNG fake');
  assert.equal(store.get(a.renderId, '../manifest').error, 'invalid-variant');
  assert.equal(store.get('../../etc/passwd', 'png').error, 'invalid-id');
  assert.equal(store.get('r-0000000000000000', 'png').error, 'not-found');
  assert.equal(store.get(a.renderId, 'constructor').error, 'invalid-variant');
  const outside = mkdtempSync(join(tmpdir(), 'bw-outside-'));
  writeFileSync(join(outside, 'card.png'), 'secret'); writeFileSync(join(outside, 'manifest.json'), '{}');
  symlinkSync(outside, join(root, 'r-1111111111111111'));
  assert.equal(store.get('r-1111111111111111', 'png').error, 'not-found');
  const ids = []; for (let i = 0; i < 4; i++) { t += 1; ids.push(store.save(result).renderId); }
  assert.equal(store.list().length, 3);
  assert.equal(store.get(ids[0], 'png').error, 'not-found');
  t += 2000;
  assert.equal(store.get(ids[3], 'png').error, 'not-found');
  assert.equal(store.list().length, 0);
  assert.ok(existsSync(join(outside, 'card.png')), 'cleanup never follows symlinks out of the root');
  rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true });
});
