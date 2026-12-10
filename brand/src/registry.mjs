// One asset registry shared by the essay and the renderer.
// Pixel characters come from the essay's own source (src/components/article/trust-art.ts),
// pictograms from the vendored canon (src/data/pictograms.mjs). Nothing here is redrawn.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, WEBSITE } from './paths.mjs';
import * as art from '../../src/components/article/trust-art.ts';
import { PICTOGRAMS } from '../../src/data/pictograms.mjs';
import * as engine from '../../src/data/pictogram-engine.mjs';

export const REGISTRY_VERSION = '1.0.0';

/* Same markup as src/components/article/TrustPixels.astro: one rect per cell with a light seam. */
export function pixelSvg({ cells, width, height }) {
  const rects = cells.map(({ x, y, fill }) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}" stroke="#ffffff" stroke-opacity=".3" stroke-width=".06"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" aria-hidden="true">${rects}</svg>`;
}

const pixel = (id, title, source, grid, extra = {}) => ({ id, kind: 'pixel', title, source, width: grid.width, height: grid.height, svg: () => pixelSvg(grid), ...extra });
const buddySticker = { cells: art.sticker(art.buddy), width: art.buddy[0].length + 2, height: art.BUDDY_H + 2 };
const sellerSticker = { cells: art.sellerSticker(), width: art.SELLER_W + 2, height: art.SELLER_H + 2 };
const ART = 'src/components/article/trust-art.ts';

const pixels = [
  pixel('trust.calculator', 'Calculator showing 58008', `${ART}#calculator`, art.calculator, { roles: ['hero'] }),
  pixel('trust.calculator.flipped', 'Calculator turned over: BOOBS', `${ART}#calculator`, art.calculator, { roles: ['hero'], rotate: 180 }),
  pixel('trust.buddy', 'The flag-bearer (sticker)', `${ART}#buddy + sticker()`, buddySticker, { roles: ['corner', 'hero'] }),
  pixel('trust.seller', 'The Tonic Seller (sticker)', `${ART}#seller`, sellerSticker, { roles: ['corner', 'hero'] }),
  pixel('trust.handbrake', 'Switch, lamp and wheel', `${ART}#handbrake`, art.handbrake, { roles: ['hero'] }),
  pixel('trust.cover', 'Flag-bearer meets the AI wagon', `${ART}#cover`, art.cover, { roles: ['hero'] }),
];

const helpers = { PL: engine.PL, PC: engine.PC, PR: engine.PR, PP: engine.PP, D: engine.D, SQ: engine.SQ, ARC: engine.ARC, LF: engine.LF, HALF: engine.HALF };
const pictograms = PICTOGRAMS.map((p) => ({
  id: `picto.${p.id}`, kind: 'pictogram', title: p.hint, category: p.cat, source: `src/data/pictograms.mjs#${p.id}`,
  width: 120, height: 120, roles: ['hero'],
  svg: () => engine.wrap(p.draw(helpers, engine.ACCENTS.amber), { size: 120 }).replace(/ width="120" height="120"/, ''),
}));

export const ASSETS = new Map([...pixels, ...pictograms].map((a) => [a.id, a]));

/* Public, serialisable view (no functions, no filesystem paths beyond repo-relative provenance). */
export function listAssets() {
  return [...ASSETS.values()].map(({ svg, ...a }) => ({ ...a, sha256: createHash('sha256').update(svg()).digest('hex') }));
}

export function assetHash(id) {
  const a = ASSETS.get(id);
  return a ? createHash('sha256').update(a.svg()).digest('hex') : null;
}

export const KIT = JSON.parse(readFileSync(join(ROOT, 'kit/brand-kit.json'), 'utf8'));

/* Fonts are read once from the website's public/fonts and embedded as data URLs (offline render). */
let fontCache = null;
export function fonts() {
  if (fontCache) return fontCache;
  fontCache = KIT.fonts.map((f) => {
    const buf = readFileSync(join(WEBSITE, f.file));
    const sha256 = createHash('sha256').update(buf).digest('hex');
    return { ...f, sha256, expected: f.sha256, dataUrl: `data:font/woff2;base64,${buf.toString('base64')}` };
  });
  return fontCache;
}

export const canonRevision = () => KIT.canon.revision;
