// Artifact store for CLI/MCP/studio renders. Private, outside the website's public output.
// Retrieval is by opaque generated id + enumerated variant only; never by filesystem path.
// Each entry expires after 24 h by default; at most 100 renders and 200 MB are kept
// (oldest removed first). Paths are re-checked with realpath so symlinks cannot escape the root.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, statSync, realpathSync, existsSync, lstatSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { newRenderId } from './render.mjs';

export const STORE_LIMITS = { ttlMs: 24 * 60 * 60 * 1000, maxRenders: 100, maxBytes: 200 * 1024 * 1024 };
export const RENDER_ID = /^r-[0-9a-f]{16}$/;
export const VARIANTS = { png: { file: 'card.png', mimeType: 'image/png' }, manifest: { file: 'manifest.json', mimeType: 'application/json' }, brief: { file: 'brief.json', mimeType: 'application/json' } };

export function createStore({ root = process.env.BW_ARTIFACT_DIR || join(homedir(), '.cache', 'bridge-work-brand', 'artifacts'), now = () => Date.now(), limits = STORE_LIMITS } = {}) {
  mkdirSync(root, { recursive: true });
  const realRoot = realpathSync(root);

  const inside = (p) => { try { const r = realpathSync(p); return r.startsWith(realRoot + sep); } catch { return false; } };
  const entries = () => readdirSync(realRoot).filter((n) => RENDER_ID.test(n)).flatMap((id) => {
    const dir = join(realRoot, id);
    if (lstatSync(dir).isSymbolicLink() || !inside(dir)) return [];
    try {
      const m = JSON.parse(readFileSync(join(dir, VARIANTS.manifest.file), 'utf8'));
      const bytes = Object.values(VARIANTS).reduce((n, v) => n + (existsSync(join(dir, v.file)) ? statSync(join(dir, v.file)).size : 0), 0);
      return [{ id, dir, createdAt: Date.parse(m.createdAt), expiresAt: Date.parse(m.expiresAt), bytes }];
    } catch { return [{ id, dir, createdAt: 0, expiresAt: 0, bytes: 0 }]; }
  }).sort((a, b) => b.createdAt - a.createdAt);

  function cleanup() {
    const t = now(); let removed = 0, total = 0, kept = 0;
    // Staging dirs left behind by a crashed save (normal saves rename within milliseconds).
    for (const n of readdirSync(realRoot)) if (/^\.staging-r-[0-9a-f]{16}$/.test(n) && Date.now() - statSync(join(realRoot, n)).mtimeMs > 10 * 60 * 1000) rmSync(join(realRoot, n), { recursive: true, force: true });
    for (const e of entries()) {
      if (e.expiresAt <= t || kept >= limits.maxRenders || total + e.bytes > limits.maxBytes) { rmSync(e.dir, { recursive: true, force: true }); removed++; continue; }
      kept++; total += e.bytes;
    }
    return { removed, kept, bytes: total };
  }

  /** Save a successful render result; returns { renderId, manifest }. */
  function save(result) {
    const id = newRenderId(), dir = join(realRoot, id), staging = join(realRoot, `.staging-${id}`);
    mkdirSync(staging);
    const created = now();
    const manifest = { ...result.manifest, renderId: id, createdAt: new Date(created).toISOString(), expiresAt: new Date(created + limits.ttlMs).toISOString(), variants: Object.keys(VARIANTS) };
    try {
      writeFileSync(join(staging, VARIANTS.png.file), result.png);
      writeFileSync(join(staging, VARIANTS.brief.file), JSON.stringify(result.brief, null, 2));
      writeFileSync(join(staging, VARIANTS.manifest.file), JSON.stringify(manifest, null, 2));
      renameSync(staging, dir); // atomic: other processes' cleanup only ever sees complete renders
    } catch (e) { rmSync(staging, { recursive: true, force: true }); throw e; }
    cleanup();
    return { renderId: id, manifest };
  }

  /** get(renderId, variant) → { data: Buffer, mimeType } | { error } */
  function get(renderId, variant = 'png') {
    if (typeof renderId !== 'string' || !RENDER_ID.test(renderId)) return { error: 'invalid-id' };
    if (!Object.hasOwn(VARIANTS, variant)) return { error: 'invalid-variant' };
    cleanup();
    const dir = join(realRoot, renderId), file = join(dir, VARIANTS[variant].file);
    if (!existsSync(file) || lstatSync(dir).isSymbolicLink() || lstatSync(file).isSymbolicLink() || !inside(file)) return { error: 'not-found' };
    return { data: readFileSync(file), mimeType: VARIANTS[variant].mimeType };
  }

  const list = () => entries().map(({ id, createdAt, expiresAt, bytes }) => ({ renderId: id, createdAt: new Date(createdAt).toISOString(), expiresAt: new Date(expiresAt).toISOString(), bytes }));

  return { root: realRoot, save, get, list, cleanup };
}
