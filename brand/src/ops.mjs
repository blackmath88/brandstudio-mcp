// Shared operations: the CLI, the MCP server and the studio call exactly these.
// Every operation is scoped to a bound kit (resolveKitId / select_kit); the brief never
// chooses the brand.
import { createHash } from 'node:crypto';
import { getKit, listKits, listKitIds, resolveKitId, validateBrief, validateKitPack, initKit, listSpecimens, getSpecimen, clearKitCache } from './kit.mjs';
import { TEMPLATES } from './template.mjs';
import { LIMITS, FORMAT_REGISTRY, SCALES, BRIEF_SCHEMA_VERSION } from './schema.mjs';
import { renderBrief, RENDERER_VERSION, RENDER_LIMITS } from './render.mjs';
import { renderSpecimenSheet } from './sheet.mjs';
import { createStore, STORE_LIMITS, VARIANTS } from './store.mjs';

export { getKit, listKits, listKitIds, resolveKitId, validateBrief, validateKitPack, initKit, listSpecimens, getSpecimen, clearKitCache };

export function getBrandKit(kit) {
  return {
    id: kit.id, name: kit.manifest.name, status: kit.manifest.status ?? 'custom', version: kit.manifest.version ?? null,
    ready: kit.ready, kitSha256: kit.sha256,
    canon: kit.manifest.canon ?? null,
    colors: kit.manifest.colors, logo: kit.manifest.logo, wordmark: kit.manifest.wordmark,
    themes: kit.manifest.themes, grammar: kit.manifest.grammar ?? [],
    fonts: kit.fonts.map(({ dataUrl, ...f }) => f),
    notices: kit.manifest.notices ?? [],
    versions: { renderer: RENDERER_VERSION, briefSchema: BRIEF_SCHEMA_VERSION, kitManifest: kit.manifest.manifestVersion },
    limits: { brief: LIMITS, render: RENDER_LIMITS, store: STORE_LIMITS },
    formats: FORMAT_REGISTRY, scales: SCALES,
    diagnostics: kit.diagnostics,
  };
}
export const listTemplates = () => Object.values(TEMPLATES);
export const assetHash = (kit, id) => {
  const a = kit.assets.get(id);
  return a ? createHash('sha256').update(a.svg()).digest('hex') : null;
};
export const listAssets = (kit, kind) => [...kit.assets.values()]
  .filter((a) => !kind || a.kind === kind)
  .map(({ svg, ...a }) => ({ ...a, sha256: assetHash(kit, a.id) }));

export function getExample(kit, name) {
  const names = listSpecimens(kit);
  const n = name ?? names[0];
  const b = getSpecimen(kit, n);
  return b.error ? { error: `Kit "${kit.id}": ${b.error}` } : b;
}
export const listExamples = (kit) => listSpecimens(kit);
export const validateBriefOp = (kit, brief) => { const v = validateBrief(brief, kit); return { ok: v.ok, diagnostics: v.diagnostics }; };

let store = null;
export const getStore = () => (store ??= createStore());

/** Render and keep the result in the artifact store. Returns { ok, renderId?, manifest }. */
export async function renderCard(kit, brief, { scale } = {}) {
  const r = await renderBrief(brief, { kit, scale });
  if (!r.ok) return { ok: false, manifest: r.manifest };
  const { renderId, manifest } = getStore().save(r);
  return { ok: true, renderId, manifest };
}

/** Specimen sheet (editor approval) for a kit; saved to the store like any render. */
export async function previewKit(kit, { scale = 1 } = {}) {
  const r = await renderSpecimenSheet(kit, { scale });
  if (!r.ok) return { ok: false, manifest: r.manifest };
  const { renderId, manifest } = getStore().save({ png: r.png, brief: r.brief, manifest: r.manifest });
  return { ok: true, renderId, manifest };
}

export function retrieveArtifact(renderId, variant = 'png') {
  const r = getStore().get(renderId, variant);
  if (r.error) return { ok: false, error: r.error, message: r.error === 'invalid-variant' ? `Variant must be one of ${Object.keys(VARIANTS).join(', ')}.` : `No artifact for that renderId (it may have expired).` };
  return { ok: true, ...r };
}
