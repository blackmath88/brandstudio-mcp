// Northlight Studio pictograms — original artwork authored for this demo kit (no third-party
// assets). Same contract as any kit asset module: export ASSETS = [{ id, kind, title, roles,
// width, height, svg(), source, category? }].
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const KIT = JSON.parse(readFileSync(new URL('./kit.json', import.meta.url), 'utf8'));
const C = KIT.colors.canonical;
const wrap = (parts, size = 120) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" fill="none" aria-hidden="true">${parts.join('')}</svg>`;

const stroke = (w) => `stroke="${C.deep}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

export const ASSETS = [
  {
    id: 'core.compass', kind: 'pictogram', title: 'Compass: ring, needle, north dot.', roles: ['hero'],
    category: 'Data · Topics', width: 120, height: 120,
    source: 'kits/northlight/assets.mjs#core.compass',
    svg: () => wrap([
      `<circle cx="60" cy="60" r="42" ${stroke(7)}/>`,
      `<path d="M60 30 L72 66 L60 60 L48 66 Z" fill="${C.amber}"/>`,
      `<circle cx="60" cy="60" r="7" fill="${C.deep}"/>`,
      `<path d="M60 12 L60 20" ${stroke(7)}/>`,
    ]),
  },
  {
    id: 'core.spark', kind: 'pictogram', title: 'Spark: four-point star with a pine core.', roles: ['hero'],
    category: 'Onboarding', width: 120, height: 120,
    source: 'kits/northlight/assets.mjs#core.spark',
    svg: () => wrap([
      `<path d="M60 14 C64 40 70 50 96 60 C70 70 64 80 60 106 C56 80 50 70 24 60 C50 50 56 40 60 14 Z" fill="${C.amber}"/>`,
      `<circle cx="60" cy="60" r="12" fill="${C.pine}"/>`,
    ]),
  },
  {
    id: 'core.wave', kind: 'pictogram', title: 'Waves: three signal strokes, amber crest.', roles: ['hero'],
    category: 'Data · Topics', width: 120, height: 120,
    source: 'kits/northlight/assets.mjs#core.wave',
    svg: () => wrap([
      `<path d="M16 44 Q38 24 60 44 T104 44" fill="none" ${stroke(7)}/>`,
      `<path d="M16 66 Q38 46 60 66 T104 66" fill="none" ${stroke(7)}/>`,
      `<path d="M16 88 Q38 68 60 88 T104 88" fill="none" ${stroke(7)}/>`,
      `<circle cx="60" cy="44" r="8" fill="${C.amber}"/>`,
    ]),
  },
  {
    id: 'core.badge', kind: 'pictogram', title: 'Badge sticker: rounded square with signal dot.', roles: ['corner'],
    category: 'Onboarding', width: 24, height: 24,
    source: 'kits/northlight/assets.mjs#core.badge',
    svg: () => wrap([
      `<rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="${C.deep}"/>`,
      `<circle cx="12" cy="12" r="5" fill="${C.amber}"/>`,
    ], 24),
  },
];
