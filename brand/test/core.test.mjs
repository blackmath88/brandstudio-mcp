import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, cpSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { validateBrief, LIMITS } from '../src/schema.mjs';
import { renderHtml, escapeHtml } from '../src/template.mjs';
import { createStore } from '../src/store.mjs';
import { KIT, ASSETS, fonts } from '../src/registry.mjs';
import { ROOT, WEBSITE } from '../src/paths.mjs';

const example = (n) => JSON.parse(readFileSync(join(ROOT, 'specimens', `${n}.json`), 'utf8'));
const fixture = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/generic.json'), 'utf8'));
const sha = (b) => createHash('sha256').update(b).digest('hex');

test('all specimens and the generic fixture validate', () => {
  for (const n of ['trust-landscape', 'trust-portrait', 'alchemy-landscape', 'a11y-portrait']) assert.equal(validateBrief(example(n)).ok, true, n);
  assert.equal(validateBrief(fixture).ok, true);
});

test('limits are enforced, never truncated', () => {
  const b = example('trust-landscape');
  const cases = {
    kicker: { ...b, kicker: 'k'.repeat(LIMITS.kicker + 1) },
    headline: { ...b, headline: 'h'.repeat(LIMITS.headline + 1) },
    footer: { ...b, footer: 'f'.repeat(LIMITS.footer + 1) },
    alt: { ...b, alt: 'a'.repeat(LIMITS.alt + 1) },
    subhead: { ...b, subhead: [{ text: 's'.repeat(200) }, { text: 's'.repeat(41) }] },
    spans: { ...b, subhead: Array.from({ length: 17 }, () => ({ text: 'x' })) },
    hero: { ...b, assets: { hero: ['picto.check', 'picto.plus', 'picto.home', 'picto.menu'] } },
  };
  for (const [k, brief] of Object.entries(cases)) {
    const v = validateBrief(brief);
    assert.equal(v.ok, false, k);
    assert.ok(v.diagnostics.length > 0, k);
    assert.equal(v.brief, undefined);
  }
  assert.equal(validateBrief({ ...b, alt: 'x'.repeat(40_000) }).diagnostics[0].code, 'request-too-large');
  assert.equal(validateBrief('{not json').diagnostics[0].code, 'json');
});

test('control characters and line breaks are rejected', () => {
  const b = example('trust-landscape');
  for (const s of ['a\nb', 'a\u0000b', 'a b']) assert.equal(validateBrief({ ...b, headline: s }).ok, false);
});

test('assets: allowlist only, roles enforced, no URLs or paths', () => {
  const b = example('trust-landscape');
  const codes = (assets) => validateBrief({ ...b, assets }).diagnostics.map((d) => d.code);
  assert.deepEqual(codes({ hero: ['picto.nope'] }), ['unknown-asset']);
  assert.ok(codes({ hero: ['https://evil.example/a.svg'] }).includes('schema'));
  assert.ok(codes({ hero: ['../../etc/passwd'] }).includes('schema'));
  assert.ok(codes({ hero: ['file:///etc/passwd'] }).includes('schema'));
  assert.deepEqual(codes({ hero: ['picto.check'], corner: 'picto.check' }), ['asset-role']);
  assert.deepEqual(codes({ hero: ['picto.check', 'trust.buddy'] }), ['mixed-hero']);
});

test('typed text is escaped; no caller markup, CSS or scripts reach the page', () => {
  const b = { ...example('trust-landscape'), headline: '<script>alert(1)</script>', kicker: '"><img src=x onerror=1>', subhead: [{ text: '</p><style>body{background:url(http://x)}</style>', emphasis: true }] };
  const v = validateBrief(b);
  assert.equal(v.ok, true);
  const html = renderHtml(v.brief);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<style>body{background:url(http'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.ok(!/https?:\/\//.test(html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '').replace(/url\(http:\/\/x\)/g, '')), 'no remote resources in the template');
  assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  // Unknown fields such as "css" are stripped by the schema and never rendered.
  const extra = validateBrief({ ...example('trust-landscape'), css: 'body{display:none}', html: '<b>x</b>' });
  assert.equal(extra.ok, true);
  assert.equal(extra.brief.css, undefined);
});

test('SAMPLE briefs are visibly labelled', () => {
  const v = validateBrief(example('a11y-portrait'));
  assert.ok(renderHtml(v.brief).includes('SAMPLE · NOT APPROVED'));
});

test('registry: essay assets come from trust-art.ts, pictograms from the vendored canon', () => {
  assert.equal(ASSETS.get('trust.calculator').source, 'src/components/article/trust-art.ts#calculator');
  assert.equal(ASSETS.get('trust.calculator.flipped').rotate, 180);
  assert.ok([...ASSETS.keys()].filter((k) => k.startsWith('picto.')).length >= 40);
});

test('canon: vendored files match the pinned design-system hashes (divergence detection)', () => {
  for (const [rel, v] of Object.entries(KIT.canon.vendored)) {
    assert.equal(sha(readFileSync(join(WEBSITE, rel))), v.sha256, `${rel} changed since canon ${KIT.canon.revision.slice(0, 7)}; reconcile and update brand-kit.json`);
  }
  for (const f of fonts()) assert.equal(f.sha256, f.expected, f.file);
});

const luminance = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
test('editorial colours: text contrast on paper meets WCAG AA', () => {
  const c = KIT.colors.editorial;
  assert.ok(contrast(c.ink, c.paper) >= 4.5);
  assert.ok(contrast(c.muted, c.paper) >= 4.5, `muted ${contrast(c.muted, c.paper).toFixed(2)}`);
  assert.ok(contrast(c.kicker, c.paper) >= 4.5, `kicker ${contrast(c.kicker, c.paper).toFixed(2)}`);
  assert.ok(contrast(c.kicker, c.plate) >= 4.5, `sample label on plate ${contrast(c.kicker, c.plate).toFixed(2)}`);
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
  // Symlinked render directory is never served.
  const outside = mkdtempSync(join(tmpdir(), 'bw-outside-'));
  writeFileSync(join(outside, 'card.png'), 'secret'); writeFileSync(join(outside, 'manifest.json'), '{}');
  symlinkSync(outside, join(root, 'r-1111111111111111'));
  assert.equal(store.get('r-1111111111111111', 'png').error, 'not-found');
  // Cap: at most 3 renders kept, oldest removed first.
  const ids = []; for (let i = 0; i < 4; i++) { t += 1; ids.push(store.save(result).renderId); }
  assert.equal(store.list().length, 3);
  assert.equal(store.get(ids[0], 'png').error, 'not-found');
  // Expiry.
  t += 2000;
  assert.equal(store.get(ids[3], 'png').error, 'not-found');
  assert.equal(store.list().length, 0);
  assert.ok(existsSync(join(outside, 'card.png')), 'cleanup never follows symlinks out of the root');
  rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true });
});

