// Kit registry: versioned brand kits under brand/kits/<id>/ (plus BW_KITS_DIR extras).
// A kit = kit.json manifest + fonts (bundled or external) + an asset source (code module or
// SVG directory) + specimens. Kits are validated before registration; a kit whose fonts are
// missing is listed as "missing-assets" and renders are refused with a clear diagnostic, so a
// clean clone works with the bundled demo kit while bridge·work stays a reference kit.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ACTIVE_KIT_FILE, DEFAULT_KIT_FILE, ROOT, WEBSITE, kitDirs, userKitsDir } from './paths.mjs';
import { validateBriefShape, LIMITS } from './schema.mjs';
import { TEMPLATES } from './template.mjs';

export const KIT_FORMAT = 'brandstudio/kit';
export const KIT_MANIFEST_VERSION = 1;
const ID_RE = /^[a-z0-9][a-z0-9-]{1,32}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const diag = (code, path, message, severity = 'error') => ({ code, path, severity, message });
const SURFACE_KEYS = ['paper', 'ink', 'muted', 'plate', 'kicker', 'flag'];
const LICENSE_NAMES = /^(licen[cs]e|copying|notice|ofl)(\.|$)/i;

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

/* ---------------------------------------------------------------- listing */

function kitCandidates() {
  const seen = new Map();
  for (const dir of kitDirs()) {
    let names = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const name of names) {
      const d = join(dir, name);
      try { if (statSync(d).isDirectory() && existsSync(join(d, 'kit.json')) && !seen.has(name)) seen.set(name, d); } catch {}
    }
  }
  return seen;
}

export function listKitIds() { return [...kitCandidates().keys()].sort(); }

/** Short public summary (no fonts/assets payloads). */
export async function listKits() {
  const out = [];
  for (const id of listKitIds()) {
    const k = await getKit(id);
    out.push({
      id: k.id, name: k.manifest?.name ?? id, status: k.manifest?.status ?? 'invalid',
      version: k.manifest?.version ?? null, ready: k.ready, kitSha256: k.sha256,
      dir: k.dir ? relative(ROOT, k.dir) : null, fonts: k.fonts.length, assets: k.assets.size,
      specimens: k.manifest ? listSpecimens(k).length : 0, diagnostics: k.diagnostics,
    });
  }
  return out;
}

/* ---------------------------------------------------------------- manifest validation */

export function validateManifestShape(m, dir) {
  const d = [];
  if (!m || typeof m !== 'object') return [diag('manifest', '', 'kit.json must be a JSON object.')];
  if (m.format !== KIT_FORMAT) d.push(diag('manifest-format', 'format', `Must be "${KIT_FORMAT}".`));
  if (m.manifestVersion !== KIT_MANIFEST_VERSION) d.push(diag('manifest-version', 'manifestVersion', `Must be ${KIT_MANIFEST_VERSION}.`));
  if (typeof m.id !== 'string' || !ID_RE.test(m.id)) d.push(diag('kit-id', 'id', 'id must match /^[a-z0-9][a-z0-9-]{1,32}$/.'));
  if (m.id && dir && !dir.endsWith(m.id)) d.push(diag('kit-id', 'id', `Directory "${dir.split('/').pop()}" should match id "${m.id}".`));
  if (typeof m.name !== 'string' || !m.name.trim()) d.push(diag('name', 'name', 'A display name is required.'));
  if (typeof m.wordmark !== 'string' || !m.wordmark.trim() || m.wordmark.length > 40) d.push(diag('wordmark', 'wordmark', 'wordmark must be 1–40 characters.'));
  if (typeof m.logo?.markSvg !== 'string' || !m.logo.markSvg.includes('<svg')) d.push(diag('logo', 'logo.markSvg', 'logo.markSvg must be an inline <svg> string.'));
  const canon = m.colors?.canonical ?? {};
  for (const [k, v] of Object.entries(canon)) if (typeof v !== 'string' || !HEX_RE.test(v)) d.push(diag('color', `colors.canonical.${k}`, `"${v}" is not a #rrggbb hex colour.`));
  for (const k of SURFACE_KEYS) {
    const v = m.colors?.surface?.[k];
    if (typeof v !== 'string' || !HEX_RE.test(v)) d.push(diag('color', `colors.surface.${k}`, `surface colour "${k}" must be a #rrggbb hex value.`));
  }
  if (!Array.isArray(m.themes) || !m.themes.length || m.themes.some((t) => typeof t !== 'string')) d.push(diag('themes', 'themes', 'themes must be a non-empty array of strings.'));
  if (!Array.isArray(m.fonts) || !m.fonts.length) d.push(diag('fonts', 'fonts', 'At least one font is required.'));
  (m.fonts ?? []).forEach((f, i) => {
    const p = `fonts.${i}`;
    if (typeof f.family !== 'string' || !f.family.trim()) d.push(diag('font-family', p, 'family is required.'));
    if (!f.weight && !f.weights) d.push(diag('font-weight', p, 'weight or weights is required.'));
    if (f.weights && (!Array.isArray(f.weights) || f.weights.some((w) => !Number.isInteger(w) || w < 100 || w > 900))) d.push(diag('font-weight', p, 'weights must be integers 100–900.'));
    if (f.weight != null && (!Number.isInteger(f.weight) || f.weight < 100 || f.weight > 900)) d.push(diag('font-weight', p, 'weight must be an integer 100–900.'));
    if (typeof f.license !== 'string' || !f.license.trim()) d.push(diag('font-license', p, 'license is required (redistribution notice).'));
    if (!f.file && !f.external) d.push(diag('font-file', p, 'Either "file" (bundled, inside the kit) or "external" (repo-root path) is required.'));
    if (f.file && f.external) d.push(diag('font-file', p, 'Use either "file" or "external", not both.'));
    if (typeof f.sha256 !== 'string' || !SHA_RE.test(f.sha256)) d.push(diag('font-sha256', `${p}.sha256`, 'sha256 must be 64 hex chars (computed by kit init for bundled fonts).'));
    if (f.licenseFile && !existsSync(join(dir, f.licenseFile))) d.push(diag('license-file', `${p}.licenseFile`, `licenseFile "${f.licenseFile}" not found in the kit.`));
    if (f.file && !existsSync(join(dir, f.file))) d.push(diag('missing-font', `${p}.file`, `Bundled font "${f.file}" not found.`));
  });
  const assets = m.assets ?? {};
  if (!assets.module && !assets.dir) d.push(diag('assets', 'assets', 'assets must declare either { "module": "assets.mjs" } or { "dir": "assets" }.'));
  if (assets.module && !existsSync(join(dir, assets.module))) d.push(diag('assets', 'assets.module', `Asset module "${assets.module}" not found.`));
  if (assets.dir && !existsSync(join(dir, assets.dir))) d.push(diag('assets', 'assets.dir', `Asset directory "${assets.dir}" not found.`));
  if (m.notices) for (const n of m.notices) if (!existsSync(join(dir, n))) d.push(diag('notice', `notices`, `Notice file "${n}" not found.`));
  return d;
}

/* ---------------------------------------------------------------- assets + fonts */

const viewBoxOf = (svg) => {
  const m = /viewBox="([\d.\s,-]+)"/.exec(svg);
  if (!m) return null;
  const [x, y, w, h] = m[1].split(/[\s,]+/).map(Number);
  return w > 0 && h > 0 ? { x, y, width: w, height: h } : null;
};

async function loadAssets(dir, manifest) {
  const d = [];
  const list = [];
  const push = (a) => {
    if (list.some((x) => x.id === a.id)) { d.push(diag('asset-id', `assets.${a.id}`, `Duplicate asset id "${a.id}".`)); return; }
    if (!ID_RE.test(a.id.replace(/\./g, '-')) && !/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(a.id)) d.push(diag('asset-id', `assets.${a.id}`, `Invalid asset id "${a.id}".`));
    if (!['pixel', 'pictogram', 'svg'].includes(a.kind)) d.push(diag('asset-kind', `assets.${a.id}`, `kind must be pixel, pictogram or svg.`));
    if (!Array.isArray(a.roles) || !a.roles.length || a.roles.some((r) => !['hero', 'corner'].includes(r))) d.push(diag('asset-roles', `assets.${a.id}`, `roles must be a non-empty subset of ["hero","corner"].`));
    let svg;
    try { svg = a.svg(); } catch (e) { d.push(diag('asset-svg', `assets.${a.id}`, `svg() failed: ${e.message}`)); return; }
    if (typeof svg !== 'string' || !svg.includes('<svg')) { d.push(diag('asset-svg', `assets.${a.id}`, 'svg() must return an <svg> string.')); return; }
    list.push({ ...a, svg: () => svg });
  };
  if (manifest.assets.module) {
    const mod = await import(pathToFileURL(join(dir, manifest.assets.module)).href);
    for (const a of mod.ASSETS ?? []) push(a);
  } else if (manifest.assets.dir) {
    const base = join(dir, manifest.assets.dir);
    const scan = (sub, role) => {
      const sub2 = join(base, sub);
      if (!existsSync(sub2)) return;
      for (const f of readdirSync(sub2).filter((f) => f.endsWith('.svg')).sort()) {
        const svgText = readFileSync(join(sub2, f), 'utf8');
        const vb = viewBoxOf(svgText) ?? { width: 120, height: 120 };
        push({
          id: f.replace(/\.svg$/, ''), kind: 'svg', title: f, roles: [role], width: vb.width, height: vb.height,
          source: `${relative(ROOT, join(sub2, f))}`, svg: () => svgText,
        });
      }
    };
    scan('', 'hero'); scan('hero', 'hero'); scan('corner', 'corner');
  }
  return { assets: new Map(list.map((a) => [a.id, a])), diagnostics: d };
}

function loadFonts(dir, manifest) {
  return manifest.fonts.map((f) => {
    const rel = f.file ?? f.external;
    const abs = f.file ? join(dir, f.file) : join(WEBSITE, f.external);
    const inside = f.file ? abs.startsWith(resolve(dir) + '/') : true;
    let present = inside && existsSync(abs), actual = null, dataUrl = null;
    if (present) {
      const buf = readFileSync(abs);
      actual = sha256(buf);
      dataUrl = `data:font/woff2;base64,${buf.toString('base64')}`;
    }
    return { ...f, file: rel, present, sha256: actual, expected: f.sha256, matches: present && actual === f.sha256, dataUrl, external: Boolean(f.external) };
  });
}

/* ---------------------------------------------------------------- loading */

const cache = new Map();
async function loadKit(dir) {
  const key = resolve(dir);
  if (cache.has(key)) return cache.get(key);
  const fail = (diagnostics, manifest = null) => ({ id: manifest?.id ?? key.split('/').pop(), dir: key, manifest, assets: new Map(), fonts: [], ready: false, diagnostics, sha256: null });
  let manifest;
  try { manifest = readJson(join(key, 'kit.json')); } catch (e) {
    const k = fail([diag('manifest', '', `kit.json is not valid JSON: ${e.message}`)]); cache.set(key, k); return k;
  }
  const diagnostics = validateManifestShape(manifest, key);
  const { assets, diagnostics: ad } = await loadAssets(key, manifest);
  diagnostics.push(...ad);
  const fonts = loadFonts(key, manifest);
  for (const f of fonts) {
    if (!f.present) diagnostics.push(diag('missing-font', `fonts.${f.family}`, f.external
      ? `External font "${f.file}" is not present. Supply it from the licensed source (see README / the kit note), e.g. bridge-work-website @ 59ac7a4 → ${f.file}.`
      : `Bundled font "${f.file}" is missing.`));
    else if (!f.matches) diagnostics.push(diag('font-hash', `fonts.${f.family}`, `Font "${f.file}" hash ${f.sha256?.slice(0, 12)}… does not match the manifest (${f.expected.slice(0, 12)}…).`));
  }
  const ready = !diagnostics.some((x) => x.severity === 'error');
  const kit = { id: manifest.id ?? key.split('/').pop(), dir: key, manifest, assets, fonts, ready, diagnostics, sha256: sha256(readFileSync(join(key, 'kit.json'))) };
  cache.set(key, kit);
  return kit;
}

export async function getKit(id) {
  const dir = kitCandidates().get(id);
  if (!dir) {
    return { id, dir: null, manifest: null, assets: new Map(), fonts: [], ready: false, sha256: null,
      diagnostics: [diag('unknown-kit', '', `Unknown kit "${id}". Available: ${[...kitCandidates().keys()].join(', ') || '(none)'}.`)] };
  }
  return loadKit(dir);
}
export const clearKitCache = () => cache.clear();

/** flag > BW_KIT > brand/.active-kit (`kit select`) > kits/default > first ready kit */
export async function resolveKitId(flag) {
  const ids = listKitIds();
  const pick = flag || process.env.BW_KIT || (existsSync(ACTIVE_KIT_FILE) ? readFileSync(ACTIVE_KIT_FILE, 'utf8').trim() : '') || (existsSync(DEFAULT_KIT_FILE) ? readFileSync(DEFAULT_KIT_FILE, 'utf8').trim() : '');
  if (pick) {
    if (!ids.includes(pick)) throw new Error(`Unknown kit "${pick}". Available: ${ids.join(', ')}.`);
    return pick;
  }
  for (const id of ids) if ((await getKit(id)).ready) return id;
  return ids[0];
}

/* ---------------------------------------------------------------- specimens */

export function listSpecimens(kit) {
  const dir = join(kit.dir, 'specimens');
  try { return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => f.replace(/\.json$/, '')); } catch { return []; }
}
export function getSpecimen(kit, name) {
  const names = listSpecimens(kit);
  if (!names.includes(name)) return { error: `Unknown example "${name}". Available: ${names.join(', ') || '(none)'}` };
  return readJson(join(kit.dir, 'specimens', `${name}.json`));
}

/* ---------------------------------------------------------------- brief validation against a kit */

export function validateBrief(input, kit) {
  const v = validateBriefShape(input);
  if (!v.ok) return v;
  const brief = v.brief;
  const diagnostics = [...v.diagnostics];
  const template = TEMPLATES[brief.templateId];
  if (!template) diagnostics.push(diag('unknown-template', 'templateId', `Unknown template "${brief.templateId}". This kit offers: ${Object.keys(TEMPLATES).join(', ')}.`));
  else if (!template.formats.includes(brief.format)) diagnostics.push(diag('format-template', 'format', `Template "${brief.templateId}" does not support format "${brief.format}" (supports: ${template.formats.join(', ')}).`));
  if (!kit.manifest.themes.includes(brief.theme)) diagnostics.push(diag('unknown-theme', 'theme', `Kit "${kit.id}" has no theme "${brief.theme}" (available: ${kit.manifest.themes.join(', ')}).`));
  const ids = [...brief.assets.hero, ...(brief.assets.corner ? [brief.assets.corner] : [])];
  if (ids.length > LIMITS.assets) diagnostics.push(diag('too-many-assets', 'assets', `At most ${LIMITS.assets} assets.`));
  brief.assets.hero.forEach((id, i) => {
    const a = kit.assets.get(id);
    if (!a) diagnostics.push(diag('unknown-asset', `assets.hero.${i}`, `Unknown asset "${id}" in kit "${kit.id}". Use list_assets for the allowlist.`));
    else if (!a.roles.includes('hero')) diagnostics.push(diag('asset-role', `assets.hero.${i}`, `"${id}" cannot be a hero asset.`));
  });
  if (brief.assets.corner) {
    const a = kit.assets.get(brief.assets.corner);
    if (!a) diagnostics.push(diag('unknown-asset', 'assets.corner', `Unknown asset "${brief.assets.corner}" in kit "${kit.id}".`));
    else if (!a.roles.includes('corner')) diagnostics.push(diag('asset-role', 'assets.corner', `"${brief.assets.corner}" cannot be a corner asset.`));
  }
  const kinds = new Set(brief.assets.hero.map((id) => kit.assets.get(id)?.kind).filter(Boolean));
  if (kinds.size > 1) diagnostics.push(diag('mixed-hero', 'assets.hero', 'Hero assets must all be pixel art or all pictograms.'));
  if (kit.assets.get(brief.assets.hero[0])?.kind === 'pixel' && brief.assets.hero.length > 1) diagnostics.push(diag('hero-count', 'assets.hero', 'Pixel-art heroes take exactly one asset.'));
  const ok = !diagnostics.some((d) => d.severity === 'error');
  return ok ? { ok, brief, diagnostics } : { ok, diagnostics };
}

/* ---------------------------------------------------------------- pack validation + init (BYOB) */

export async function validateKitPack(dirOrId) {
  const isPath = dirOrId.includes('/') || dirOrId.startsWith('.');
  const target = isPath ? resolve(dirOrId) : kitCandidates().get(dirOrId);
  if (!target || !existsSync(join(target, 'kit.json'))) return { ok: false, diagnostics: [diag('not-a-kit', '', `No kit.json in ${dirOrId}.`)] };
  clearKitCache();
  const fresh = isPath ? await loadKit(target) : await getKit(dirOrId);
  const diagnostics = [...fresh.diagnostics];
  // specimens must validate against this kit
  for (const name of listSpecimens(fresh)) {
    const brief = getSpecimen(fresh, name);
    if (brief.error) { diagnostics.push(diag('specimen', `specimens.${name}`, brief.error)); continue; }
    const v = validateBrief(brief, fresh);
    for (const d of v.diagnostics) diagnostics.push(diag(d.code, `specimens.${name}.${d.path}`, d.message));
  }
  // a redistributable kit must carry a license/notice
  const rootFiles = existsSync(target) ? readdirSync(target) : [];
  if (!rootFiles.some((f) => LICENSE_NAMES.test(f))) diagnostics.push(diag('license', '', 'No LICENSE/NOTICE file at the kit root; bundled assets must be redistributable.'));
  const ok = !diagnostics.some((d) => d.severity === 'error');
  return { ok, id: fresh.id, dir: target, diagnostics, kit: ok ? { id: fresh.id, name: fresh.manifest.name, ready: fresh.ready, sha256: fresh.sha256 } : undefined };
}

const DEFAULT_MARK = (id, colors) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><rect width="11" height="11" fill="${colors.canonical?.[0] ?? '#333'}"/><rect x="13" width="11" height="11" fill="#888"/><rect y="13" width="11" height="11" fill="#888"/><path d="M13 24 A11 11 0 0 0 24 13 L24 24 Z" fill="#c00"/></svg>`;

/**
 * initKit({ from, id, name, force }) — scaffold a new kit from an authorised local asset folder:
 *   <from>/LICENSE|NOTICE* (required)  <from>/kit.json (optional overrides + font declarations)
 *   <from>/fonts/*  <from>/assets/{,hero,corner}/*.svg  <from>/specimens/*.json (optional)
 * The folder is copied into the kits directory, hashes computed, and the pack validated before
 * it is registered (listed by listKits).
 */
export async function initKit({ from, id, name, force = false }) {
  const src = resolve(from);
  const diagnostics = [];
  if (!existsSync(src) || !statSync(src).isDirectory()) return { ok: false, diagnostics: [diag('source', '', `Source folder "${from}" does not exist.`)] };
  const srcFiles = readdirSync(src);
  if (!srcFiles.some((f) => LICENSE_NAMES.test(f))) return { ok: false, diagnostics: [diag('license', '', 'The source folder must contain a LICENSE/NOTICE file — only redistributable assets can be registered.')] };
  const overrides = existsSync(join(src, 'kit.json')) ? readJson(join(src, 'kit.json')) : {};
  const kitId = id ?? overrides.id;
  if (!kitId || !ID_RE.test(kitId)) return { ok: false, diagnostics: [diag('kit-id', '', 'Provide --id matching /^[a-z0-9][a-z0-9-]{1,32}$/ (or "id" in the source kit.json).')] };
  if (!existsSync(join(src, 'fonts')) || !readdirSync(join(src, 'fonts')).some((f) => /\.(woff2?|ttf|otf)$/i.test(f))) return { ok: false, diagnostics: [diag('fonts', 'fonts/', 'The source folder needs a fonts/ directory with at least one font file; declare family/weights in kit.json.')] };
  if (!existsSync(join(src, 'assets'))) return { ok: false, diagnostics: [diag('assets', 'assets/', 'The source folder needs an assets/ directory with SVG files (assets/hero/, assets/corner/).')] };
  const declaredFonts = Array.isArray(overrides.fonts) ? overrides.fonts : [];
  const fontFiles = readdirSync(join(src, 'fonts')).filter((f) => /\.(woff2?|ttf|otf)$/i.test(f));
  for (const f of fontFiles) if (!declaredFonts.some((d) => d.file === `fonts/${f}`)) diagnostics.push(diag('undeclared-font', `fonts/${f}`, 'Every font file must be declared in the source kit.json (family, weight(s), license).'));
  for (const d of declaredFonts) if (!existsSync(join(src, d.file))) diagnostics.push(diag('font-file', d.file, 'Declared font file not found in the source folder.'));

  const target = join(userKitsDir(), kitId);
  if (existsSync(target)) {
    if (!force) return { ok: false, diagnostics: [diag('exists', '', `Kit "${kitId}" already exists at ${relative(ROOT, target)}. Use --force to replace it.`)] };
    rmSync(target, { recursive: true, force: true });
  }
  mkdirSync(target, { recursive: true });
  for (const sub of ['fonts', 'assets', 'specimens']) if (existsSync(join(src, sub))) cpSync(join(src, sub), join(target, sub), { recursive: true });
  for (const f of srcFiles.filter((f) => LICENSE_NAMES.test(f) && statSync(join(src, f)).isFile())) cpSync(join(src, f), join(target, f));

  const colors = overrides.colors ?? { canonical: { ink: '#1f2937', accent: '#0f766e' }, surface: { paper: '#f8f6f1', ink: '#1f2937', muted: '#5c6672', plate: '#e8e6df', kicker: '#9a3412', flag: '#e11d48' } };
  const fonts = declaredFonts.map((f) => {
    const abs = join(target, f.file);
    return { ...f, bundled: true, file: f.file, sha256: existsSync(abs) ? sha256(readFileSync(abs)) : f.sha256 };
  });
  const manifest = {
    format: KIT_FORMAT, manifestVersion: KIT_MANIFEST_VERSION,
    id: kitId, version: overrides.version ?? '1.0.0',
    name: name ?? overrides.name ?? kitId,
    status: overrides.status ?? 'custom',
    ...(overrides.note ? { note: overrides.note } : {}),
    wordmark: overrides.wordmark ?? kitId,
    logo: overrides.logo ?? { name: 'Default mark', markSvg: DEFAULT_MARK(kitId, colors), source: 'Generated by kit init; replace with your own mark.' },
    colors,
    themes: overrides.themes ?? ['cream'],
    fonts,
    assets: { dir: 'assets' },
    grammar: overrides.grammar ?? ['The agent chooses the message; the brand owns the visual grammar; the renderer produces the artifact.'],
    provenance: { createdBy: 'brandstudio-mcp kit init', from: relative(ROOT, src), createdAt: new Date().toISOString(), ...(overrides.provenance ?? {}) },
    notices: readdirSync(target).filter((f) => LICENSE_NAMES.test(f)),
  };
  writeFileSync(join(target, 'kit.json'), JSON.stringify(manifest, null, 2) + '\n');
  if (!existsSync(join(target, 'specimens')) || !readdirSync(join(target, 'specimens')).length) {
    mkdirSync(join(target, 'specimens'), { recursive: true });
    const heroAsset = readdirSync(join(target, 'assets', 'hero')).find((f) => f.endsWith('.svg'))?.replace(/\.svg$/, '') ?? readdirSync(join(target, 'assets')).find((f) => f.endsWith('.svg'))?.replace(/\.svg$/, '');
    writeFileSync(join(target, 'specimens', 'starter.json'), JSON.stringify({
      schemaVersion: 'bw.brief/1', templateId: 'editorial-card', format: 'portrait', theme: manifest.themes[0],
      kicker: 'Starter specimen', headline: `${manifest.name}: your first card.`,
      subhead: [{ text: 'Replace this copy, approve the specimen sheet, then render.' }],
      footer: `${kitId}.example · fictional`, assets: { hero: heroAsset ? [heroAsset] : [] },
      alt: `Starter specimen card for ${manifest.name}.`, sample: true,
    }, null, 2) + '\n');
  }
  clearKitCache();
  const v = await validateKitPack(kitId);
  return { ok: v.ok, id: kitId, dir: target, manifest, diagnostics: [...diagnostics, ...v.diagnostics] };
}
