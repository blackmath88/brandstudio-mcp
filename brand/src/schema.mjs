// Creative brief v1: Effect Schema for structure and limits, then kit checks (kit.mjs).
// Typed text only. No markup, no paths, no URLs, no CSS. Overflow is diagnosed, never truncated.
// Formats live in a registry (FORMAT_REGISTRY): dimensions, channel, slot limits, template
// compatibility and accessible-text requirements per format.
import { Schema } from 'effect';

export const BRIEF_SCHEMA_VERSION = 'bw.brief/1';
export const LIMITS = {
  requestBytes: 32 * 1024,
  kicker: 40, headline: 100, subheadTotal: 240, footer: 120, alt: 500,
  assets: 8, spans: 16,
};

export const FORMAT_REGISTRY = {
  portrait: {
    id: 'portrait', label: 'LinkedIn feed card (portrait)', channel: 'linkedin',
    width: 1080, height: 1350, aspect: '4:5',
    use: 'Feed post image. The headline is the first thing read; keep it under ~60 characters for one line.',
    textRequirements: { alt: `required, ≤ ${LIMITS.alt} chars, describes image + headline`, headline: `≤ ${LIMITS.headline} chars` },
    templates: ['editorial-card'],
  },
  landscape: {
    id: 'landscape', label: 'LinkedIn link card (landscape)', channel: 'linkedin',
    width: 1200, height: 627, aspect: '1.91:1',
    use: 'Link preview card. Short headline; the plate carries the visual.',
    textRequirements: { alt: `required, ≤ ${LIMITS.alt} chars`, headline: `≤ ${LIMITS.headline} chars` },
    templates: ['editorial-card'],
  },
  square: {
    id: 'square', label: 'Generic square social card', channel: 'social',
    width: 1200, height: 1200, aspect: '1:1',
    use: 'Generic social channels (Instagram feed, OG fallback). Same grammar, taller plate.',
    textRequirements: { alt: `required, ≤ ${LIMITS.alt} chars`, headline: `≤ ${LIMITS.headline} chars` },
    templates: ['editorial-card'],
  },
};
export const FORMATS = Object.fromEntries(Object.entries(FORMAT_REGISTRY).map(([k, v]) => [k, { width: v.width, height: v.height }]));
export const FORMAT_IDS = Object.keys(FORMAT_REGISTRY);
export const SCALES = [1, 2];

/* Printable text: no control characters (newlines included). Escaping happens in the template. */
const Text = (max, min = 0) => {
  let s = Schema.String.check(Schema.isMaxLength(max), Schema.isPattern(new RegExp('^[^\\u0000-\\u001f\\u007f\\u2028\\u2029]*$'), { message: 'must not contain control characters or line breaks' }));
  return min ? s.check(Schema.isMinLength(min)) : s;
};
const AssetId = Schema.String.check(Schema.isMaxLength(64), Schema.isPattern(/^[a-z0-9]+(\.[a-z0-9-]+)+$/, { message: 'must be a registry asset id like "core.compass" or "picto.check"' }));

export const Span = Schema.Struct({
  text: Text(LIMITS.subheadTotal, 1),
  emphasis: Schema.optionalKey(Schema.Boolean),
});

export const Brief = Schema.Struct({
  schemaVersion: Schema.Literal(BRIEF_SCHEMA_VERSION),
  templateId: Schema.String.check(Schema.isMaxLength(40), Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/, { message: 'template id like "editorial-card"' })),
  format: Schema.Literals(FORMAT_IDS),
  scale: Schema.optionalKey(Schema.Literals([1, 2])),
  theme: Schema.String.check(Schema.isMaxLength(24), Schema.isPattern(/^[a-z0-9-]+$/, { message: 'theme id like "cream"; must exist in the active kit' })),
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
 * validateBriefShape(unknown | string) → { ok, brief?, diagnostics[] }
 * Structure + global limits only (asset ids are checked against the active kit in kit.mjs).
 * Accepts a parsed object or a JSON string (the size limit applies to the serialised form).
 */
export function validateBriefShape(input) {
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

  const ok = !diagnostics.some((d) => d.severity === 'error');
  return ok ? { ok, brief, diagnostics } : { ok, diagnostics };
}
