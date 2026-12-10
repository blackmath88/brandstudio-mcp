// Shared operations: the CLI, the MCP server and the studio call exactly these.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { KIT, listAssets as registryAssets, REGISTRY_VERSION } from './registry.mjs';
import { TEMPLATES } from './template.mjs';
import { validateBrief as validate, LIMITS, FORMATS, SCALES, BRIEF_SCHEMA_VERSION } from './schema.mjs';
import { renderBrief, RENDERER_VERSION, RENDER_LIMITS } from './render.mjs';
import { createStore, STORE_LIMITS, VARIANTS } from './store.mjs';
import { ROOT } from './paths.mjs';

const SPECIMENS = join(ROOT, 'specimens');
export const EXAMPLES = Object.fromEntries(readdirSync(SPECIMENS).filter((f) => f.endsWith('.json')).sort().map((f) => [f.replace(/\.json$/, ''), join(SPECIMENS, f)]));

export function getBrandKit() {
  return {
    ...KIT,
    versions: { renderer: RENDERER_VERSION, registry: REGISTRY_VERSION, briefSchema: BRIEF_SCHEMA_VERSION },
    limits: { brief: LIMITS, render: RENDER_LIMITS, store: STORE_LIMITS },
    formats: FORMATS, scales: SCALES,
  };
}
export const listTemplates = () => Object.values(TEMPLATES);
export const listAssets = (kind) => registryAssets().filter((a) => !kind || a.kind === kind);
export function getExample(name = 'trust-landscape') {
  if (!Object.hasOwn(EXAMPLES, name)) return { error: `Unknown example "${name}". Available: ${Object.keys(EXAMPLES).join(', ')}` };
  return JSON.parse(readFileSync(EXAMPLES[name], 'utf8'));
}
export const listExamples = () => Object.keys(EXAMPLES);
export const validateBrief = (brief) => { const v = validate(brief); return { ok: v.ok, diagnostics: v.diagnostics }; };

let store = null;
export const getStore = () => (store ??= createStore());

/** Render and keep the result in the artifact store. Returns { ok, renderId?, manifest }. */
export async function renderCard(brief, { scale } = {}) {
  const r = await renderBrief(brief, { scale });
  if (!r.ok) return { ok: false, manifest: r.manifest };
  const { renderId, manifest } = getStore().save(r);
  return { ok: true, renderId, manifest };
}

export function retrieveArtifact(renderId, variant = 'png') {
  const r = getStore().get(renderId, variant);
  if (r.error) return { ok: false, error: r.error, message: r.error === 'invalid-variant' ? `Variant must be one of ${Object.keys(VARIANTS).join(', ')}.` : `No artifact for that renderId (it may have expired).` };
  return { ok: true, ...r };
}
