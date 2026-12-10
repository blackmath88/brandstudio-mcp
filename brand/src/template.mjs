// editorial-card v1: the approved Trust LinkedIn composition as a data-driven template.
// Identity (wordmark, palette, fonts, logo mark) is NOT hardcoded here — it comes from the
// active kit manifest (kits/<id>/kit.json), passed as `kit` to renderHtml. The CSS below is the
// prototype's (docs/design-references/trust/linkedin/card.py) with the scratch file:// paths
// replaced by embedded fonts and registry assets. Change it only with a fidelity run and owner
// review.
import { FORMATS } from './schema.mjs';

export const TEMPLATES = {
  'editorial-card': {
    id: 'editorial-card', version: '1.0.0', title: 'Editorial card',
    formats: ['portrait', 'landscape', 'square'], themes: ['cream'],
    slots: { kicker: 'mono, uppercase', headline: 'sans light', subhead: 'spans, emphasis = ink + medium', footer: 'mono', hero: '1 pixel asset or 1–3 pictograms', corner: 'optional sticker in the plate corner' },
    source: 'docs/design-references/trust/linkedin/card.py (approved 7 Dec 2026), identity extracted to the kit manifest',
  },
};

export const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const surface = (kit) => kit.manifest.colors.surface;

function fontFaces(kit) {
  return kit.fonts.map((f) => {
    const weight = f.variable ? `${Math.min(...f.weights)} ${Math.max(...f.weights)}` : String(f.weight);
    return `@font-face { font-family: '${f.family}'; font-weight: ${weight}; src: url('${f.dataUrl}'); font-display: block; }`;
  }).join('\n');
}

const base = (kit, W, H) => {
  const c = surface(kit);
  const sans = kit.fonts.find((f) => !/mono/i.test(f.family))?.family ?? 'sans-serif';
  const mono = kit.fonts.find((f) => /mono/i.test(f.family))?.family ?? 'monospace';
  return `
* { box-sizing: border-box; margin: 0; }
body { width: ${W}; height: ${H}; background: ${c.paper}; color: ${c.ink}; font-family: '${sans}', sans-serif; overflow: hidden; }
.card { position: relative; width: ${W}; height: ${H}; display: grid; }
.mark { display: inline-flex; vertical-align: -4px; margin-right: 10px; }
.mark svg { width: 24px; height: 24px; display: block; }
.brand { font-size: 22px; font-weight: 600; letter-spacing: -.01em; }
.kicker { font: 400 18px/1.4 '${mono}', monospace; letter-spacing: .14em; text-transform: uppercase; color: ${c.kicker}; }
h1 { font-weight: 300; letter-spacing: -.055em; line-height: .95; }
.sub { color: ${c.muted}; line-height: 1.35; }
.sub strong { color: ${c.ink}; font-weight: 500; }
.plate { background: ${c.plate}; border-radius: 26px; display: grid; place-items: center; position: relative; }
.calc { transform: rotate(180deg); image-rendering: pixelated; }
.calc svg { display: block; width: 100%; height: auto; }
.shadow { filter: drop-shadow(0 12px 0 rgba(0,0,0,.10)); }
.buddy { position: absolute; width: 96px; }
.buddy svg { display: block; width: 100%; height: auto; }
.flagbar { width: 46px; height: 12px; background: ${c.flag}; }
.foot { font: 400 17px '${mono}', monospace; color: ${c.muted}; letter-spacing: .04em; }
`;
};

/* Format geometry from the approved prototype. cell = px per pixel-art cell (calculator: 300/31, 400/31). */
const GEOMETRY = {
  landscape: { calcWidth: 300, buddyWidth: 84, pictoWidth: [240, 170, 116], plateInner: 420, extra: `
.card { grid-template-columns: 470px 1fr; gap: 56px; padding: 48px 64px 48px 48px; }
.plate { height: 531px; }
.calc { width: 300px; }
.buddy { left: 26px; bottom: 22px; width: 84px; }
.text { display: flex; flex-direction: column; justify-content: center; gap: 22px; }
h1 { font-size: 86px; }
.sub { font-size: 27px; max-width: 520px; }
.foot { position: absolute; right: 64px; bottom: 44px; }
.brandrow { position: absolute; right: 64px; top: 50px; }` },
  portrait: { calcWidth: 400, buddyWidth: 104, pictoWidth: [320, 260, 200], plateInner: 900, extra: `
.card { grid-template-rows: auto 1fr auto; gap: 40px; padding: 64px; }
.plate { height: 100%; }
.calc { width: 400px; }
.buddy { left: 34px; bottom: 30px; width: 104px; }
.text { display: flex; flex-direction: column; gap: 22px; }
h1 { font-size: 112px; }
.sub { font-size: 34px; max-width: 860px; }
.top { display: flex; justify-content: space-between; align-items: center; }` },
  square: { calcWidth: 340, buddyWidth: 84, pictoWidth: [280, 200, 140], plateInner: 500, extra: `
.card { grid-template-columns: 546px 1fr; gap: 56px; padding: 64px; }
.plate { height: 100%; }
.calc { width: 340px; }
.buddy { left: 26px; bottom: 22px; width: 84px; }
.text { display: flex; flex-direction: column; justify-content: center; gap: 22px; }
h1 { font-size: 78px; }
.sub { font-size: 27px; max-width: 520px; }
.foot { position: absolute; right: 64px; bottom: 44px; }
.brandrow { position: absolute; right: 64px; top: 56px; }` },
};

const EXTRA_CSS = (kit) => {
  const c = surface(kit);
  const mono = kit.fonts.find((f) => /mono/i.test(f.family))?.family ?? 'monospace';
  return `
.picto-row { display: flex; gap: 36px; align-items: center; justify-content: center; }
.picto svg { display: block; width: 100%; height: auto; }
.sample { position: absolute; top: 22px; right: 22px; font: 400 15px '${mono}', monospace; letter-spacing: .16em; color: ${c.kicker}; border: 2px solid ${c.kicker}; padding: 6px 10px 5px; border-radius: 6px; background: ${c.paper}; }
`;
};

function hero(brief, kit, g) {
  const ids = brief.assets.hero;
  const first = kit.assets.get(ids[0]);
  if (first.kind === 'pixel') {
    const cell = g.calcWidth / 31; // the calculator's cell size is the scale for all pixel art
    const style = [];
    if (first.width !== 31) style.push(`width: ${Math.min(Math.round(first.width * cell * 100) / 100, g.plateInner)}px`);
    if (!first.rotate) style.push('transform: none');
    return `<div class="shadow" data-check="hero"><div class="calc"${style.length ? ` style="${style.join('; ')}"` : ''}>${first.svg()}</div></div>`;
  }
  const w = g.pictoWidth[ids.length - 1];
  return `<div class="picto-row" data-check="hero">${ids.map((id) => `<div class="picto" style="width: ${w}px">${kit.assets.get(id).svg()}</div>`).join('')}</div>`;
}

function corner(brief, kit, g) {
  if (!brief.assets.corner) return '';
  const a = kit.assets.get(brief.assets.corner);
  const width = Math.round(g.buddyWidth * a.width / 20 * 100) / 100; // the buddy sticker is 20 cells wide
  return `<div class="buddy"${width === g.buddyWidth ? '' : ` style="width: ${width}px"`}>${a.svg()}</div>`;
}

const subhead = (spans) => spans.map((s) => s.emphasis ? `<strong>${escapeHtml(s.text)}</strong>` : escapeHtml(s.text)).join('');
const brandMark = (kit) => `<span class="mark">${kit.manifest.logo.markSvg}</span>${escapeHtml(kit.manifest.wordmark)}`;

/** Full standalone HTML document for a validated brief under the given kit. */
export function renderHtml(brief, kit) {
  const { width, height } = FORMATS[brief.format];
  const g = GEOMETRY[brief.format];
  const css = `${fontFaces(kit)}${base(kit, `${width}px`, `${height}px`)}${g.extra}${EXTRA_CSS(kit)}`;
  const sample = brief.sample ? `<p class="sample" data-check="sample">SAMPLE · NOT APPROVED</p>` : '';
  const plate = `<div class="plate" data-check="plate">${sample}${hero(brief, kit, g)}${corner(brief, kit, g)}</div>`;
  const kicker = `<p class="kicker" data-check="kicker">${escapeHtml(brief.kicker)}</p>`;
  const h1 = `<h1 data-check="headline">${escapeHtml(brief.headline)}</h1>`;
  const sub = brief.subhead.length ? `\n    <p class="sub" data-check="subhead">${subhead(brief.subhead)}</p>` : '';
  const foot = brief.footer ? `<p class="foot" data-check="footer">${escapeHtml(brief.footer)}</p>` : '';
  const body = brief.format === 'portrait'
    ? `<div class="card">
  <div class="text">
    <div class="top">${kicker}<p class="brand" data-check="logo">${brandMark(kit)}</p></div>
    ${h1}${sub}
  </div>
  ${plate}
  ${foot}
</div>`
    : `<div class="card">
  ${plate}
  <div class="text">
    <div class="flagbar"></div>
    ${kicker}
    ${h1}${sub}
  </div>
  <p class="brandrow brand" data-check="logo">${brandMark(kit)}</p>
  ${foot}
</div>`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:"><style>${css}</style>\n${body}`;
}
