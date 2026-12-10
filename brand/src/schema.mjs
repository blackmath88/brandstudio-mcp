// Creative brief v1: Effect Schema for structure and limits, then registry/semantic checks.
// Typed text only. No markup, no paths, no URLs, no CSS. Overflow is diagnosed, never truncated.
import { Schema } from 'effect';
import { ASSETS } from './registry.mjs';

export const BRIEF_SCHEMA_VERSION = 'bw.brief/1';
export const LIMITS = {
  requestBytes: 32 * 1024,
  kicker: 40, headline: 100, subheadTotal: 240, footer: 120, alt: 500,
  assets: 8, spans: 16,
};
export const FORMATS = {
  portrait: { width: 1080, height: 1350 },
  landscape: { width: 1200, height: 627 },
};
export const SCALES = [1, 2];

/* Printable text: no control characters (newlines included). Escaping happens in the template. */
const Text = (max, min = 0) => {
  let s = Schema.String.check(Schema.isMaxLength(max), Schema.isPattern(new RegExp('^[^\\u0000-\\u001f\\u007f\\u2028\\u2029]*$'), { message: 'must not contain control characters or line breaks' }));
  return min ? s.check(Schema.isMinLength(min)) : s;
};
const AssetId = Schema.String.check(Schema.isMaxLength(64), Schema.isPattern(/^[a-z0-9]+(\.[a-z0-9-]+)+$/, { message: 'must be a registry asset id like "trust.buddy" or "picto.check"' }));

export const Span = Schema.Struct({
  text: Text(LIMITS.subheadTotal, 1),
  emphasis: Schema.optionalKey(Schema.Boolean),
});

export const Brief = Schema.Struct({
  schemaVersion: Schema.Literal(BRIEF_SCHEMA_VERSION),
  templateId: Schema.Literal('editorial-card'),
  format: Schema.Literals(['portrait', 'landscape']),
  scale: Schema.optionalKey(Schema.Literals([1, 2])),
  theme: Schema.Literal('cream'),
  kicker: Text(LIMITS.kicker, 1),
  headline: Text(LIMITS.headline, 1),
  subhead: Schema.Array(Span).check(Schema.isMaxLength(LIMITS.spans)),
  footer: Text(LIMITS.footer),
  assets: Schema.Struct({
    hero: Schema.Array(AssetId).check(Schema.isMinLength(1), Schema.isMaxLength(3)),
    corner: Schema.optionalKey(AssetId),
  }),
  article: Schema.optionalKey(Schema.Struct({
    slug: Schema.String.check(Schema.isMaxLength(120), Schema.isPattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)),
    locale: Schema.Literals(['en', 'de']),
  })),
  alt: Text(LIMITS.alt, 1),
  sample: Schema.optionalKey(Schema.Boolean),
});

const standard = Schema.toStandardSchemaV1(Brief);
const diag = (code, path, message, severity = 'error') => ({ code, path, severity, message });
const pathOf = (p = []) => p.map((k) => (typeof k === 'object' && k !== null ? k.key : k)).map(String).join('.');

/**
 * validateBrief(unknown | string) → { ok, brief?, diagnostics[] }
 * Accepts a parsed object or a JSON string (the size limit applies to the serialised form).
 */
export function validateBrief(input) {
  let raw = input;
  const text = typeof input === 'string' ? input : JSON.stringify(input ?? null);
  const bytes = Buffer.byteLength(text ?? '', 'utf8');
  if (bytes > LIMITS.requestBytes) return { ok: false, diagnostics: [diag('request-too-large', '', `Brief is ${bytes} bytes; the limit is ${LIMITS.requestBytes}.`)] };
  if (typeof input === 'string') {
    try { raw = JSON.parse(input); } catch (e) { return { ok: false, diagnostics: [diag('json', '', `Not valid JSON: ${e.message}`)] }; }
  }
  const r = standard['~standard'].validate(raw);
  if (r.issues) return { ok: false, diagnostics: r.issues.map((i) => diag('schema', pathOf(i.path), i.message)) };
  const brief = r.value;
  const diagnostics = [];

  const total = brief.subhead.reduce((n, s) => n + s.text.length, 0);
  if (total > LIMITS.subheadTotal) diagnostics.push(diag('subhead-too-long', 'subhead', `Subhead is ${total} characters; the limit is ${LIMITS.subheadTotal} across all spans.`));

  const ids = [...brief.assets.hero, ...(brief.assets.corner ? [brief.assets.corner] : [])];
  if (ids.length > LIMITS.assets) diagnostics.push(diag('too-many-assets', 'assets', `At most ${LIMITS.assets} assets.`));
  brief.assets.hero.forEach((id, i) => {
    const a = ASSETS.get(id);
    if (!a) diagnostics.push(diag('unknown-asset', `assets.hero.${i}`, `Unknown asset "${id}". Use list_assets for the allowlist.`));
    else if (!a.roles.includes('hero')) diagnostics.push(diag('asset-role', `assets.hero.${i}`, `"${id}" cannot be a hero asset.`));
  });
  if (brief.assets.corner) {
    const a = ASSETS.get(brief.assets.corner);
    if (!a) diagnostics.push(diag('unknown-asset', 'assets.corner', `Unknown asset "${brief.assets.corner}". Use list_assets for the allowlist.`));
    else if (!a.roles.includes('corner')) diagnostics.push(diag('asset-role', 'assets.corner', `"${brief.assets.corner}" cannot be a corner asset.`));
  }
  const kinds = new Set(brief.assets.hero.map((id) => ASSETS.get(id)?.kind).filter(Boolean));
  if (kinds.size > 1) diagnostics.push(diag('mixed-hero', 'assets.hero', 'Hero assets must all be pixel art or all pictograms.'));
  if (ASSETS.get(brief.assets.hero[0])?.kind === 'pixel' && brief.assets.hero.length > 1) diagnostics.push(diag('hero-count', 'assets.hero', 'Pixel-art heroes take exactly one asset.'));

  const ok = !diagnostics.some((d) => d.severity === 'error');
  return ok ? { ok, brief, diagnostics } : { ok, diagnostics };
}
