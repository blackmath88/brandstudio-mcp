// Specimen sheet: render every specimen of a kit and composite them side by side into one PNG
// for editor approval (the "preview" step of kit onboarding). Saved to the artifact store like
// any render, with its own manifest format.
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import { renderBrief, manifestBase } from './render.mjs';
import { listSpecimens, getSpecimen } from './kit.mjs';

const GAP = 32, PAD = 32, TARGET_H = 720, BG = 0xf2f0ea;

function scaleNearest(src, dstW, dstH) {
  const out = new PNG({ width: dstW, height: dstH });
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / dstH));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / dstW));
      const si = (sy * src.width + sx) << 2, di = (y * dstW + x) << 2;
      out.data[di] = src.data[si]; out.data[di + 1] = src.data[si + 1]; out.data[di + 2] = src.data[si + 2]; out.data[di + 3] = src.data[si + 3];
    }
  }
  return out;
}

/**
 * renderSpecimenSheet(kit, { scale }) → { ok, png, brief, manifest } | { ok:false, manifest }
 * All specimens render at the requested card scale, then are scaled to a common height.
 */
export async function renderSpecimenSheet(kit, { scale = 1 } = {}) {
  const names = listSpecimens(kit);
  if (!names.length) return { ok: false, manifest: manifestBase(kit, { ok: false, stage: 'sheet', diagnostics: [{ code: 'no-specimens', path: 'specimens', severity: 'error', message: `Kit "${kit.id}" has no specimens to preview.` }] }) };
  if (!kit.ready) return { ok: false, manifest: manifestBase(kit, { ok: false, stage: 'kit', diagnostics: [...kit.diagnostics, { code: 'kit-not-ready', path: '', severity: 'error', message: `Kit "${kit.id}" is not ready.` }] }) };
  const items = [];
  for (const name of names) {
    const brief = getSpecimen(kit, name);
    const r = await renderBrief(brief, { kit, scale });
    if (!r.ok) return { ok: false, manifest: { ...r.manifest, format: 'brandstudio/specimen-sheet', stage: `sheet:${name}`, sheetOf: kit.id } };
    items.push({ name, brief, png: r.png, manifest: r.manifest });
  }
  const decoded = items.map((it) => ({ ...it, img: PNG.sync.read(it.png) }));
  const scaled = decoded.map((it) => {
    const h = TARGET_H, w = Math.max(1, Math.round((it.img.width * h) / it.img.height));
    return { ...it, small: scaleNearest(it.img, w, h), w, h };
  });
  const W = PAD * 2 + scaled.reduce((n, s) => n + s.w, 0) + GAP * (scaled.length - 1);
  const H = PAD * 2 + TARGET_H;
  const sheet = new PNG({ width: W, height: H });
  sheet.data.fill(0);
  for (let i = 0; i < sheet.data.length; i += 4) { sheet.data[i] = (BG >> 16) & 255; sheet.data[i + 1] = (BG >> 8) & 255; sheet.data[i + 2] = BG & 255; sheet.data[i + 3] = 255; }
  let x = PAD;
  for (const s of scaled) {
    for (let y = 0; y < s.h; y++) for (let px = 0; px < s.w; px++) {
      const si = (y * s.w + px) << 2, di = ((PAD + y) * W + (x + px)) << 2;
      sheet.data[di] = s.small.data[si]; sheet.data[di + 1] = s.small.data[si + 1]; sheet.data[di + 2] = s.small.data[si + 2]; sheet.data[di + 3] = 255;
    }
    x += s.w + GAP;
  }
  const png = PNG.sync.write(sheet);
  const manifest = {
    ...manifestBase(kit, {}),
    format: 'brandstudio/specimen-sheet', manifestVersion: 1,
    ok: true, stage: 'done', sheetOf: kit.id, sheetScale: scale,
    width: W, height: H,
    items: items.map((it) => ({
      name: it.name, format: it.manifest.format, width: it.manifest.width, height: it.manifest.height,
      briefSha256: it.manifest.briefSha256, outputSha256: it.manifest.output.sha256, diagnostics: it.manifest.diagnostics,
    })),
    output: { mimeType: 'image/png', bytes: png.length, sha256: createHash('sha256').update(png).digest('hex') },
    alt: `Specimen sheet for kit "${kit.manifest.name}": ${names.join(', ')}.`,
    diagnostics: [],
  };
  return { ok: true, png, brief: { sheetOf: kit.id, specimens: names }, manifest };
}
