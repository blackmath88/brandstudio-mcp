// Pixel art for the trust essay. Chunky, few cells, one loud colour.
// A dot leaves a cell empty. The flag-bearer is the same 18 × 18 sprite in every scene.
// Rendering (light seams between cells) lives in TrustPixels.astro.

export const palette: Record<string, string> = {
  k: '#252130', // outline ink
  b: '#896046', // hat
  c: '#f0c6a0', // skin
  g: '#477e73', // coat
  G: '#33615a', // coat shade, roof
  n: '#354654', // trousers, tyres
  r: '#d94c53', // the signal: flag and wagon body
  R: '#b83f46', // signal shade
  w: '#fbfaf6', // light: lettering, hubs, paper
  s: '#c9d8d3', // window glass
  y: '#e0b25c', // lamp
  e: '#aab5a3', // ground line
  m: '#8b928e', // metal, text lines
  d: '#3a3f44', // dashboard
};

/** Tones for the rail scenes, drawn from the same palette. */
export const tones = {
  ink: palette.k, red: palette.r, teal: palette.g, glass: palette.s, ground: palette.e,
  paper: palette.w, panel: '#dfe0d6', gold: '#bc8c3d', grey: palette.m, blue: '#9fb8bf', dash: palette.d,
};

// Two eyes, a hat, a coat and a flag on a pole.
export const buddy = [
  '..........rrrrrrr.',
  '..........rrrrrrr.',
  '..........rrrrrrr.',
  '...kkkkk..r.......',
  '..kbbbbbk.r.......',
  '..kbbbbbk.r.......',
  '.kkkkkkkkkr.......',
  '..kccccck.r.......',
  '..kckckck.r.......',
  '..kccccck.r.......',
  '...kkkkk..r.......',
  '..kkgggkk.r.......',
  '.kgggggggcr.......',
  '.kgkgggkk.r.......',
  '..kgggggk.r.......',
  '..knnknnk.r.......',
  '..knk.knk.r.......',
  '.kkkk.kkkkr.......',
];
export const BUDDY_H = buddy.length;

export type Pixel = { x: number; y: number; fill: string };

export type Rect = (x: number, y: number, w: number, h: number, fill: string) => void;
export type Sprite = (x: number, y: number, rows: readonly string[], colors?: Record<string, string>) => void;

export function paint(draw: (rect: Rect, sprite: Sprite) => void): Pixel[] {
  const cells = new Map<string, Pixel>();
  const rect: Rect = (x, y, width, height, fill) => {
    for (let j = y; j < y + height; j++) {
      for (let i = x; i < x + width; i++) cells.set(`${i},${j}`, { x: i, y: j, fill });
    }
  };
  const sprite: Sprite = (x, y, rows, colors = palette) => {
    rows.forEach((row, j) => Array.from(row).forEach((key, i) => {
      if (colors[key]) rect(x + i, y + j, 1, 1, colors[key]);
    }));
  };
  draw(rect, sprite);
  return [...cells.values()];
}

/** A filled disc on the cell grid. */
export function disc(rect: Rect, cx: number, cy: number, radius: number, fill: string) {
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      if (x * x + y * y <= radius * radius + radius * 0.6) rect(cx + x, cy + y, 1, 1, fill);
    }
  }
}

export const buddyPixels = paint((_, sprite) => sprite(0, 0, buddy));

// A second frame for the guide: the flag flutters, everything else holds still.
const flutter = ['..........rrrrrr..', '..........rrrrrrr.', '..........rrrrr...'];
export const buddyFrames = [buddy, [...flutter, ...buddy.slice(3)]] as const;

// Walking frames for the small guide in the corner, after the MCP Lab critters' two-step walk.
const stride = ['..knk.knk.r.......', '...knkkn..r.......', '..kkkk.kk.r.......'];
export const walkFrames = [buddy, [...flutter, ...buddy.slice(3, 15), ...stride]] as const;

/** Toolbox icons, 7 × 7: map, eye, scales, hourglass, flag. */
export const toolIcons: readonly (readonly string[])[] = [
  ['xx.x.xx', 'x..x..x', 'xx.x.xx', '.......', 'xx.x.xx', 'x..x..x', 'xx.x.xx'],
  ['.......', '..xxx..', '.x...x.', 'x..x..x', '.x...x.', '..xxx..', '.......'],
  ['...x...', 'xxxxxxx', 'x..x..x', 'x..x..x', 'xx.x.xx', '...x...', '.xxxxx.'],
  ['xxxxxxx', '.x...x.', '..x.x..', '...x...', '..x.x..', '.x.x.x.', 'xxxxxxx'],
  ['x......', 'xxxxx..', 'xxxxxx.', 'xxxxx..', 'x......', 'x......', 'x......'],
];

/** The toolbox: a red box with a handle and five flags, for the closing chapter. */
export const toolboxScene = paint((rect, sprite) => {
  const p = palette;
  rect(0, 29, 64, 1, p.e);
  sprite(2, 29 - BUDDY_H, buddy);
  const flags = [p.r, p.y, p.g, p.r, p.s];
  flags.forEach((colour, i) => {
    const x = 28 + i * 6;
    rect(x, 8, 1, 10, p.k);
    rect(x + 1, 8, 4, 3, colour);
  });
  rect(33, 12, 14, 2, p.k);
  rect(33, 12, 2, 5, p.k);
  rect(45, 12, 2, 5, p.k);
  rect(24, 16, 32, 13, p.k);
  rect(25, 17, 30, 11, p.r);
  rect(25, 20, 30, 1, p.R);
  rect(38, 19, 4, 3, p.y);
  rect(39, 20, 2, 1, p.k);
});

/**
 * Sticker mode, after the MCP Lab critters: a one-cell white outline around the
 * silhouette so the figure reads on any ground. Returns cells offset by one.
 */
export function sticker(rows: readonly string[], outline = '#ffffff'): Pixel[] {
  return paint((rect, sprite) => {
    rows.forEach((row, y) => Array.from(row).forEach((key, x) => {
      if (key === '.') return;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) rect(x + 1 + dx, y + 1 + dy, 1, 1, outline);
    }));
    sprite(1, 1, rows);
  });
}

const wheel = ['.kkk.', 'knnnk', 'knwnk', 'knnnk', '.kkk.'];
export const glyphs: Record<string, string[]> = {
  A: ['.x.', 'xxx', 'x.x'],
  I: ['x', 'x', 'x'],
  P: ['xx.', 'x.x', 'xx.', 'x..', 'x..'],
  check: ['......x', '.....xx', 'x...xx.', 'xx.xx..', '.xxx...', '..x....'],
};

/** The AI wagon: 34 × 14 cells, facing left towards the flag-bearer. */
export function drawWagon(rect: Rect, sprite: Sprite, ox: number, oy: number) {
  const p = palette;
  // Silhouette, then fills.
  rect(ox + 3, oy, 29, 1, p.k);
  rect(ox + 2, oy + 1, 31, 1, p.k);
  rect(ox + 3, oy + 1, 29, 1, p.G);
  rect(ox + 1, oy + 2, 33, 10, p.k);
  // Windows with passengers, each a little different, each with two eyes.
  const hair = [p.b, p.k, p.y, p.n];
  const shirt = [p.g, p.y, p.s, p.R];
  for (let i = 0; i < 4; i++) {
    const x = ox + 4 + i * 7;
    rect(x, oy + 3, 5, 4, p.s);
    rect(x + 1, oy + 3, 3, 1, hair[i]);
    rect(x + 1, oy + 4, 3, 2, p.c);
    rect(x + 1, oy + 4, 1, 1, p.k);
    rect(x + 3, oy + 4, 1, 1, p.k);
    rect(x + 1, oy + 6, 3, 1, shirt[i]);
  }
  // Windscreen at the front (left).
  rect(ox + 2, oy + 3, 1, 4, p.s);
  // Red body with lamp and "AI" lettering.
  rect(ox + 2, oy + 8, 31, 3, p.r);
  rect(ox + 1, oy + 8, 1, 2, p.y);
  sprite(ox + 16, oy + 8, glyphs.A, { x: p.w });
  sprite(ox + 20, oy + 8, glyphs.I, { x: p.w });
  sprite(ox + 5, oy + 9, wheel);
  sprite(ox + 25, oy + 9, wheel);
}

/** Cover: the flag-bearer on the left, the wagon facing him from the right. */
export const cover = {
  width: 64,
  height: 21,
  cells: paint((rect, sprite) => {
    rect(0, 19, 64, 1, palette.e);
    sprite(6, 1, buddy);
    drawWagon(rect, sprite, 26, 5);
  }),
};

/** Rail scene of the wagon, same cells on a 64 × 32 stage. */
export const wagonScene = paint((rect, sprite) => {
  rect(0, 29, 64, 1, palette.e);
  sprite(2, 29 - BUDDY_H, buddy);
  drawWagon(rect, sprite, 26, 15);
});

/**
 * The handbrake in the text: switch → dashboard lamp → wheel.
 * The lamp is identical whatever it is wired to; that is the point.
 */
export const handbrake = {
  width: 64,
  height: 24,
  cells: paint((rect, sprite) => {
    const p = palette;
    // Console with the switch and a finger pressing it.
    rect(2, 12, 16, 10, p.k);
    rect(3, 13, 14, 8, p.d);
    rect(6, 14, 8, 6, p.k);
    rect(7, 15, 6, 4, p.m);
    sprite(9, 15, glyphs.P.slice(0, 4), { x: p.w });
    rect(8, 4, 5, 1, p.k);
    rect(8, 5, 1, 9, p.k);
    rect(12, 5, 1, 9, p.k);
    rect(9, 5, 3, 9, p.c);
    // Dashed wire to the dashboard.
    for (let x = 19; x < 24; x += 2) rect(x, 16, 1, 1, p.m);
    // Dashboard pod with the glowing lamp.
    rect(24, 6, 16, 16, p.k);
    rect(25, 7, 14, 14, p.d);
    disc(rect, 32, 14, 5, p.R);
    disc(rect, 32, 14, 4, p.d);
    rect(26, 14, 1, 1, p.R);
    rect(38, 14, 1, 1, p.R);
    sprite(31, 12, glyphs.P, { x: p.r });
    // Dashed wire to the wheel.
    for (let x = 41; x < 46; x += 2) rect(x, 16, 1, 1, p.m);
    // Wheel with disc and red calliper.
    disc(rect, 54, 14, 8, p.k);
    disc(rect, 54, 14, 7, p.n);
    disc(rect, 54, 14, 4, p.m);
    disc(rect, 54, 14, 1, p.w);
    rect(57, 7, 4, 5, p.k);
    rect(58, 8, 2, 3, p.r);
    rect(0, 23, 64, 1, p.e);
  }),
};

/**
 * The Tonic Seller: the flag-bearer's contemporary and dark twin. Same era,
 * same pixel grid, a top hat, a purple coat and a bottle of glowing "Trust
 * Tonic" held up where the flag-bearer holds his flag. He sells the feeling;
 * what is in the bottle is not his department.
 */
export const sellerColours: Record<string, string> = {
  ...palette, h: '#2b2433', p: '#5b3a6e', P: '#7d5596', j: '#3fae6a', J: '#8be0b0', y: '#d9b45a',
};
export const seller = [
  '......kkkkk.........',
  '......khhhk.........',
  '......khhhk.....kk..',
  '......kyyyk.....kk..',
  '....kkkkkkkkk..kJJk.',
  '.....kcccccck..kJjk.',
  '.....kckcckck..kjjk.',
  '.....kcccccck..kjjk.',
  '.....kcwywwck..kkkk.',
  '......kmmmmk....cc..',
  '.....kppwwppk..kPk..',
  '....kpPpwwpPpkkPk...',
  '...kpPppwwppPppk....',
  '...kpPyyyppppk......',
  '....kpPpppppPk......',
  '....kpPpppppPk......',
  '....kpppkkpppk......',
  '....khhk..khhk......',
  '...kkkkk..kkkkk.....',
];
export const SELLER_W = seller[0].length;
export const SELLER_H = seller.length;
export const sellerSticker = (): Pixel[] => paint((rect, sprite) => {
  seller.forEach((row, y) => Array.from(row).forEach((key, x) => {
    if (key === '.') return;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) rect(x + 1 + dx, y + 1 + dy, 1, 1, '#ffffff');
  }));
  sprite(1, 1, seller, sellerColours);
});

/** Rail scene: the Tonic Seller beside his cart of bottles. */
export const sellerScene = paint((rect, sprite) => {
  const p = sellerColours;
  rect(0, 29, 64, 1, p.e);
  sprite(3, 29 - SELLER_H, seller, p);
  // Cart: roof, sign, shelf of bottles, wheels.
  rect(28, 4, 32, 3, p.k);
  rect(29, 5, 30, 1, p.P);
  rect(30, 8, 28, 6, p.k);
  rect(31, 9, 26, 4, p.y);
  const T = ['xxx', '.x.', '.x.'];
  [0, 4, 8, 12, 16].forEach((dx, i) => { if (i % 2 === 0) sprite(33 + dx, 9, T, { x: p.k }); else rect(34 + dx, 10, 2, 2, p.k); });
  rect(30, 14, 28, 10, p.k);
  rect(31, 15, 26, 8, p.p);
  for (let i = 0; i < 6; i++) { const x = 33 + i * 4; rect(x, 17, 2, 4, i % 2 ? p.J : p.j); rect(x, 16, 2, 1, p.k); }
  rect(30, 23, 28, 1, p.k);
  for (const cx of [35, 52]) { rect(cx - 2, 24, 5, 5, p.k); rect(cx - 1, 25, 3, 3, p.n); rect(cx, 26, 1, 1, p.w); }
});

/**
 * The calculator that says BOOBS: 58008 on a pixel LCD. Turned over by CSS,
 * the same cells read upside down. Digits are a 3 × 5 pixel font.
 */
const lcdDigits: Record<string, string[]> = {
  // Seven-segment shapes, 4 × 7, the way a pocket calculator draws them.
  '8': ['xxxx', 'x..x', 'x..x', 'xxxx', 'x..x', 'x..x', 'xxxx'],
  '0': ['xxxx', 'x..x', 'x..x', 'x..x', 'x..x', 'x..x', 'xxxx'],
  '5': ['xxxx', 'x...', 'x...', 'xxxx', '...x', '...x', 'xxxx'],
};
export const calculator = {
  width: 31,
  height: 40,
  cells: paint((rect, sprite) => {
    const p = palette;
    rect(1, 0, 29, 40, p.k);
    rect(0, 1, 31, 38, p.k);
    rect(1, 1, 29, 38, p.d);
    // LCD window: unlit segments faintly visible, lit ones in ink.
    rect(2, 2, 28, 11, p.k);
    rect(3, 3, 26, 9, '#b9c4a2');
    [...'58008'].forEach((d, i) => {
      sprite(4 + i * 5, 4, lcdDigits['8'], { x: '#a7b291' });
      sprite(4 + i * 5, 4, lcdDigits[d], { x: '#2b2d24' });
    });
    // A small solar strip, because every pocket calculator had one.
    rect(18, 14, 10, 2, '#4a3f36');
    for (const x of [20, 23, 26]) rect(x, 14, 1, 2, '#6b5a4c');
    // Keys: four rows of four, one red equals key.
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const x = 3 + col * 7;
        const y = 18 + row * 5;
        const isEquals = row === 3 && col === 3;
        const isOp = col === 3;
        rect(x, y, 5, 4, p.k);
        rect(x, y, 5, 3, isEquals ? p.r : isOp ? '#c9b48f' : p.w);
      }
    }
  }),
};

/** The cover in layers, so the page can animate them separately. */
export const coverLayers = {
  width: 64,
  height: 21,
  ground: paint(rect => rect(0, 19, 64, 1, palette.e)),
  buddy: buddyFrames.map(rows => paint((_, sprite) => sprite(6, 1, rows))),
  wagon: paint((rect, sprite) => drawWagon(rect, sprite, 26, 5)),
};
