import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { FoeKind, JetId, PaintDef } from './content';
import { Geo, mix, rgb, type Rgb, type Skin, type V3 } from './geo';
import { noise } from './world';

/** Every aircraft, ship and building. They face +z with +y up; one unit is about a metre. */

export interface Model {
  body: Mesh;
  /** Cockpit glass. */
  glass: Mesh | null;
  /** Lights and hot engines, which glow. */
  glow: Mesh | null;
  /** Wheels, for the deck. */
  gear: Mesh | null;
  /** Middle of each exhaust and its radius. */
  engines: readonly (readonly [x: number, y: number, z: number, r: number])[];
  /** Half the wing span, and where the tips are, for vapour trails. */
  tip: V3;
}

interface Parts {
  body: Geo;
  glass: Geo;
  glow: Geo;
  gear: Geo;
}

const METAL = '#4a4d52';
const DARK = '#1b1d21';
const HOT = '#ff8a3c';
const RED = '#ff3a30';
const GREEN = '#35ff7d';

interface Colors {
  hull: string;
  shade: string;
  trim: string;
}

/** Light underneath, two-tone on top, with soft patches. */
function camo(c: Colors, seed: number, scale = 0.42): Skin {
  const hull = rgb(c.hull);
  const shade = rgb(c.shade);
  const belly = mix(hull, [1, 1, 1], 0.12);
  return (x, y, z, up) => {
    const n = noise(Math.abs(x) * scale + seed, z * scale * 0.8 + seed * 3 + y * 0.3);
    const patch = Math.min(1, Math.max(0, (n - 0.42) * 7));
    const top = mix(hull, shade, patch);
    return mix(belly, top, Math.min(1, Math.max(0, up * 2.2 + 0.5)));
  };
}

const tint = (hex: string, k: number): Rgb => {
  const c = rgb(hex);
  return [c[0] * k, c[1] * k, c[2] * k];
};

/** A skin with its outer end in another colour. */
const tipped =
  (skin: Skin, color: string, test: (x: number, y: number, z: number) => boolean): Skin =>
  (x, y, z, up) =>
    test(Math.abs(x), y, z) ? rgb(color) : typeof skin === 'string' ? rgb(skin) : skin(x, y, z, up);

/** The hot end: a ring of metal petals and the glow inside. */
function nozzle(p: Parts, x: number, y: number, z: number, r: number, flat = false) {
  const h = flat ? r * 0.55 : r;
  const ring = (dz: number, k: number) => ({
    z: z + dz,
    x,
    y,
    w: r * k,
    h: h * k,
    p: flat ? 5 : 2,
  });
  p.body.loft([ring(0.5, 1.04), ring(-0.1, 1.06), ring(-0.75, 0.86)], METAL, { smooth: 2 });
  p.body.loft([ring(-0.62, 0.8), ring(-0.78, 0.84)], DARK, { smooth: 1 });
  p.glow.loft([ring(-0.77, 0.68), ring(-0.8, 0.68)], HOT, { smooth: 1 });
}

/** A missile hanging under or beside a wing. */
function store(p: Parts, at: V3, length = 2.6, r = 0.1, color = '#e6e8ea') {
  const l = length;
  p.body.lathe(
    [
      [l * 0.5, 0.01],
      [l * 0.42, r * 0.8],
      [l * 0.3, r],
      [-l * 0.5, r],
    ],
    at,
    color,
    10,
  );
  for (const a of [0.78, 2.36]) {
    p.body.moved(at, [0, 0, a], () => {
      p.body.box([r * 6.5, 0.03, r * 3.4], [0, 0, -l * 0.42], METAL);
      p.body.box([r * 5, 0.03, r * 2], [0, 0, l * 0.2], METAL);
    });
  }
}

/** Glass over a pilot with a helmet, on a seat. */
function cockpit(
  p: Parts,
  z: number,
  y: number,
  w: number,
  h: number,
  length: number,
  helmet: string,
) {
  const l = length;
  p.glass.loft(
    [
      { z: z + l * 0.5, w: 0.02, h: 0.02, y: y - h * 0.18 },
      { z: z + l * 0.34, w: w * 0.62, h: h * 0.62, y: y - h * 0.02 },
      { z: z + l * 0.08, w, h, y },
      { z: z - l * 0.2, w: w * 0.96, h: h * 0.94, y: y - h * 0.04 },
      { z: z - l * 0.5, w: w * 0.4, h: h * 0.3, y: y - h * 0.24 },
    ],
    '#ffffff',
    { sides: 20, smooth: 5 },
  );
  // Frame bow, tub, seat and pilot.
  p.body.loft(
    [
      { z: z + l * 0.46, w: w * 0.62, h: h * 0.5, y: y - h * 0.42, p: 3 },
      { z: z - l * 0.46, w: w * 0.9, h: h * 0.5, y: y - h * 0.42, p: 3 },
    ],
    DARK,
    { smooth: 1 },
  );
  p.body.box([w * 0.9, h * 0.95, 0.16], [0, y + h * 0.1, z - l * 0.17], '#2a2d33');
  p.body.ball([w * 0.42, h * 0.36, w * 0.46], [0, y + h * 0.34, z - l * 0.06], helmet, 12);
  p.body.ball(
    [w * 0.34, h * 0.17, w * 0.2],
    [0, y + h * 0.33, z - l * 0.06 + w * 0.32],
    '#0b0d10',
    10,
  );
  p.body.box([w * 1.1, h * 0.36, 0.4], [0, y - h * 0.02, z - l * 0.05], '#4b5340');
}

/** Air intake with a dark mouth. */
function intake(p: Parts, at: V3, w: number, h: number, back: number, skin: Skin, boxy = 4) {
  const [x, y, z] = at;
  p.body.loft(
    [
      { z, x, y, w, h, p: boxy },
      { z: z - 0.5, x, y, w: w * 1.03, h: h * 1.04, p: boxy },
      { z: z - back * 0.6, x: x * 0.98, y: y + h * 0.1, w, h: h * 0.95, p: 3 },
      { z: z - back, x: x * 0.82, y: y + h * 0.35, w: w * 0.7, h: h * 0.6 },
    ],
    skin,
    { cap: '#08090b', smooth: 3 },
  );
  p.body.loft(
    [
      { z: z + 0.012, x, y, w: w * 0.86, h: h * 0.82, p: boxy },
      { z: z - 0.1, x, y, w: w * 0.86, h: h * 0.82, p: boxy },
    ],
    '#050608',
    { smooth: 1 },
  );
}

function wheel(g: Geo, x: number, y0: number, z: number, r: number, twin = false) {
  const strut = y0 + 1.75 - r;
  g.box([0.12, strut, 0.14], [x, y0 - strut / 2, z], '#c9ccd0');
  g.box([0.07, strut * 0.8, 0.07], [x, y0 - strut * 0.45, z + 0.24], '#9da1a6');
  for (const s of twin ? [-0.17, 0.17] : [0]) {
    g.moved([x + s, -1.75 + r, z], [0, Math.PI / 2, 0], () => {
      g.lathe(
        [
          [-0.12, r * 0.86],
          [-0.07, r],
          [0.07, r],
          [0.12, r * 0.86],
        ],
        [0, 0, 0],
        '#17181a',
        16,
      );
      g.lathe(
        [
          [-0.13, r * 0.5],
          [0.13, r * 0.5],
        ],
        [0, 0, 0],
        '#c9ccd0',
        12,
      );
    });
  }
}

function lights(p: Parts, x: number, y: number, z: number) {
  p.glow.ball([0.09, 0.07, 0.16], [-x, y, z], RED, 8);
  p.glow.ball([0.09, 0.07, 0.16], [x, y, z], GREEN, 8);
}

// ── The player's jets ────────────────────────────────────────────────────────

const JET_PARTS: Record<JetId, (p: Parts, c: Colors) => Pick<Model, 'engines' | 'tip'>> = {
  // Single engine, chin intake, bubble canopy.
  kestrel(p, c) {
    const s = camo(c, 3.1);
    const b = p.body;
    b.loft(
      [
        { z: 8.4, w: 0.02, h: 0.02, y: -0.12 },
        { z: 7.7, w: 0.19, h: 0.18, y: -0.1 },
        { z: 6.2, w: 0.43, h: 0.42, y: -0.04 },
        { z: 4.4, w: 0.62, h: 0.62, y: 0.02 },
        { z: 2.2, w: 0.84, h: 0.78, y: 0 },
        { z: -0.6, w: 1.08, h: 0.86, y: -0.04, p: 2.4 },
        { z: -3.4, w: 1.04, h: 0.82, y: 0, p: 2.4 },
        { z: -5.6, w: 0.8, h: 0.76, y: 0.04 },
        { z: -6.7, w: 0.68, h: 0.68, y: 0.05 },
      ],
      tipped(s, '#2c3036', (_x, _y, z) => z > 7.45),
      { sides: 28 },
    );
    b.lathe(
      [
        [1.2, 0.012],
        [0, 0.045],
      ],
      [0, -0.12, 8.35],
      METAL,
      6,
    );
    b.loft(
      [
        { z: 1.3, w: 0.42, h: 0.5, y: 0.62 },
        { z: -0.8, w: 0.4, h: 0.46, y: 0.66 },
        { z: -4.6, w: 0.24, h: 0.3, y: 0.62 },
        { z: -6.3, w: 0.1, h: 0.12, y: 0.62 },
      ],
      s,
    );
    cockpit(p, 3.1, 0.62, 0.5, 0.66, 3.9, '#e8eaec');
    intake(p, [0, -0.92, 3.1], 0.6, 0.36, 4.6, s);
    b.both(() => {
      // Strake, wing and tailplane.
      b.foil(
        [
          { x: 0.5, y: 0.08, z: 4.4, chord: 3.6, thick: 0.06 },
          { x: 1.15, y: 0.06, z: 2.1, chord: 2.4, thick: 0.06 },
        ],
        s,
      );
      b.foil(
        [
          { x: 0.85, y: 0.04, z: 1.75, chord: 5.1, thick: 0.13 },
          { x: 4.85, y: 0.02, z: -1.35, chord: 1.55, thick: 0.05 },
        ],
        tipped(s, c.trim, (x) => x > 4.62),
      );
      b.foil(
        [
          { x: 0.75, y: -0.08, z: -4.2, chord: 2.7, thick: 0.08 },
          { x: 2.95, y: -0.28, z: -5.75, chord: 1.15, thick: 0.03 },
        ],
        s,
      );
      // Ventral fin, launch rails and missiles.
      b.foil(
        [
          { x: 0.45, y: -0.55, z: -3.7, chord: 1.5, thick: 0.04 },
          { x: 0.85, y: -1.25, z: -4.3, chord: 0.8, thick: 0.03 },
        ],
        s,
        [0.86, 0.5, 0],
      );
      store(p, [4.98, 0.02, -1.6], 2.7);
      b.box([0.1, 0.26, 1.3], [3.1, -0.16, -1.2], METAL);
      store(p, [3.1, -0.38, -1.0], 2.9, 0.12);
    });
    b.foil(
      [
        { x: 0, y: 0.72, z: -2.5, chord: 3.9, thick: 0.12 },
        { x: 0, y: 1.25, z: -3.35, chord: 2.95, thick: 0.1 },
        { x: 0, y: 3.35, z: -5.3, chord: 1.35, thick: 0.04 },
      ],
      tipped(s, c.trim, (_x, y) => y > 2.72 && y < 3.12),
      [1, 0, 0],
    );
    nozzle(p, 0, 0.05, -6.75, 0.66);
    wheel(p.gear, 0, -0.7, 4.4, 0.32, true);
    p.gear.both(() => wheel(p.gear, 1.15, -0.5, -1.3, 0.42));
    lights(p, 4.9, 0.02, -1.4);
    return { engines: [[0, 0.05, -7.5, 0.56]], tip: [5, 0.02, -2.4] };
  },

  // Two engines far apart, twin fins, big wings.
  stormhawk(p, c) {
    const s = camo(c, 7.7);
    const b = p.body;
    b.loft(
      [
        { z: 9.3, w: 0.02, h: 0.02, y: 0.08 },
        { z: 8.4, w: 0.27, h: 0.24, y: 0.1 },
        { z: 6.6, w: 0.56, h: 0.54, y: 0.16 },
        { z: 4.4, w: 0.72, h: 0.74, y: 0.24 },
        { z: 2.0, w: 0.86, h: 0.78, y: 0.24 },
        { z: -1.4, w: 0.98, h: 0.6, y: 0.22, p: 2.6 },
        { z: -5.2, w: 0.72, h: 0.34, y: 0.16, p: 2.6 },
        { z: -7.4, w: 0.46, h: 0.12, y: 0.12 },
      ],
      tipped(s, '#2c3036', (_x, _y, z) => z > 8.1),
      { sides: 28 },
    );
    b.loft(
      [
        { z: 2.4, w: 0.44, h: 0.42, y: 0.84 },
        { z: -0.6, w: 0.42, h: 0.34, y: 0.76 },
        { z: -4.4, w: 0.3, h: 0.2, y: 0.46 },
      ],
      s,
    );
    cockpit(p, 4.5, 0.88, 0.54, 0.62, 4.9, '#e8eaec');
    b.both(() => {
      intake(p, [1.42, -0.08, 3.1], 0.5, 0.62, 3.2, s, 7);
      b.loft(
        [
          { z: 1.8, x: 1.4, y: -0.1, w: 0.56, h: 0.66, p: 4 },
          { z: -1.6, x: 1.42, y: -0.12, w: 0.68, h: 0.66, p: 2.6 },
          { z: -5.4, x: 1.4, y: -0.06, w: 0.66, h: 0.64 },
          { z: -6.7, x: 1.4, y: -0.04, w: 0.6, h: 0.58 },
        ],
        s,
      );
      b.foil(
        [
          { x: 0.6, y: 0.28, z: 5.0, chord: 5.4, thick: 0.07 },
          { x: 1.95, y: 0.24, z: 1.5, chord: 3.0, thick: 0.08 },
        ],
        s,
      );
      b.foil(
        [
          { x: 1.5, y: 0.2, z: 1.7, chord: 5.0, thick: 0.15 },
          { x: 6.1, y: 0.06, z: -1.9, chord: 1.6, thick: 0.05 },
        ],
        tipped(s, c.trim, (x) => x > 5.85),
      );
      b.foil(
        [
          { x: 1.9, y: -0.08, z: -4.6, chord: 2.9, thick: 0.08 },
          { x: 4.1, y: -0.18, z: -6.4, chord: 1.2, thick: 0.03 },
        ],
        s,
      );
      b.foil(
        [
          { x: 1.72, y: 0.4, z: -3.1, chord: 3.3, thick: 0.1 },
          { x: 2.35, y: 3.1, z: -5.2, chord: 1.45, thick: 0.04 },
        ],
        tipped(s, c.trim, (_x, y) => y > 2.5 && y < 2.9),
        [0.97, -0.22, 0],
      );
      b.box([0.1, 0.3, 1.5], [3.3, -0.12, -0.6], METAL);
      store(p, [3.12, -0.36, -0.4], 3, 0.12);
      store(p, [3.48, -0.36, -0.4], 3, 0.12);
      store(p, [4.9, -0.12, -1.5], 2.6);
      nozzle(p, 1.4, -0.04, -6.8, 0.6);
    });
    wheel(p.gear, 0, -0.4, 5.6, 0.32, true);
    p.gear.both(() => wheel(p.gear, 1.75, -0.6, -1.4, 0.44));
    lights(p, 6.1, 0.06, -2.2);
    return {
      engines: [
        [-1.4, -0.04, -7.55, 0.5],
        [1.4, -0.04, -7.55, 0.5],
      ],
      tip: [6.15, 0.06, -2.9],
    };
  },

  // Delta wing with canards.
  manta(p, c) {
    const s = camo(c, 12.4);
    const b = p.body;
    b.loft(
      [
        { z: 8.8, w: 0.02, h: 0.02, y: -0.06 },
        { z: 8.0, w: 0.2, h: 0.19, y: -0.04 },
        { z: 6.3, w: 0.46, h: 0.46, y: 0.04 },
        { z: 4.3, w: 0.64, h: 0.7, y: 0.1 },
        { z: 1.6, w: 0.96, h: 0.82, y: 0.04, p: 2.4 },
        { z: -2.2, w: 1.24, h: 0.76, y: 0, p: 2.6 },
        { z: -5.4, w: 1.12, h: 0.62, y: 0.02, p: 2.6 },
        { z: -6.8, w: 1.02, h: 0.52, y: 0.02, p: 2.6 },
      ],
      tipped(s, '#2c3036', (_x, _y, z) => z > 7.8),
      { sides: 28 },
    );
    b.lathe(
      [
        [1, 0.012],
        [0, 0.045],
      ],
      [0, -0.06, 8.75],
      METAL,
      6,
    );
    b.loft(
      [
        { z: 1.6, w: 0.42, h: 0.5, y: 0.72 },
        { z: -1.4, w: 0.4, h: 0.46, y: 0.66 },
        { z: -5.4, w: 0.24, h: 0.26, y: 0.5 },
      ],
      s,
    );
    cockpit(p, 3.7, 0.74, 0.5, 0.64, 3.9, '#d8c9a4');
    b.both(() => {
      intake(p, [0.82, -0.36, 2.9], 0.42, 0.5, 4.2, s, 3);
      // Cranked delta.
      b.foil(
        [
          { x: 0.7, y: -0.1, z: 2.9, chord: 8.3, thick: 0.15 },
          { x: 2.3, y: -0.12, z: -0.2, chord: 5.3, thick: 0.12 },
          { x: 5.35, y: -0.14, z: -3.7, chord: 1.6, thick: 0.05 },
        ],
        tipped(s, c.trim, (x) => x > 5.1),
      );
      b.foil(
        [
          { x: 0.6, y: 0.42, z: 4.0, chord: 1.9, thick: 0.07 },
          { x: 2.55, y: 0.5, z: 2.6, chord: 0.75, thick: 0.03 },
        ],
        s,
      );
      store(p, [5.45, -0.14, -4.0], 2.6);
      b.box([0.1, 0.28, 1.4], [2.7, -0.32, -1.9], METAL);
      store(p, [2.7, -0.54, -1.7], 3, 0.12);
      nozzle(p, 0.56, 0.02, -6.85, 0.5);
    });
    b.foil(
      [
        { x: 0, y: 0.5, z: -2.5, chord: 4.3, thick: 0.12 },
        { x: 0, y: 3.2, z: -5.3, chord: 1.5, thick: 0.04 },
      ],
      tipped(s, c.trim, (_x, y) => y > 2.5 && y < 2.95),
      [1, 0, 0],
    );
    wheel(p.gear, 0, -0.6, 4.9, 0.32, true);
    p.gear.both(() => wheel(p.gear, 1.6, -0.3, -2.0, 0.42));
    lights(p, 5.35, -0.14, -3.8);
    return {
      engines: [
        [-0.56, 0.02, -7.6, 0.42],
        [0.56, 0.02, -7.6, 0.42],
      ],
      tip: [5.45, -0.14, -4.9],
    };
  },

  // Stealth: sharp edges all round, slanted fins, flat exhausts.
  nightjar(p, c) {
    const s = camo(c, 21.9, 0.2);
    const b = p.body;
    b.loft(
      [
        { z: 9.0, w: 0.02, h: 0.02, y: 0 },
        { z: 7.4, w: 0.5, h: 0.32, y: 0.02, p: 1.35 },
        { z: 5.0, w: 0.98, h: 0.68, y: 0.08, p: 1.4 },
        { z: 2.2, w: 1.5, h: 0.86, y: 0.06, p: 1.5 },
        { z: -1.6, w: 1.86, h: 0.84, y: 0, p: 1.7 },
        { z: -4.8, w: 1.74, h: 0.62, y: 0, p: 2 },
        { z: -6.6, w: 1.5, h: 0.42, y: 0.02, p: 2.6 },
      ],
      s,
      { sides: 28 },
    );
    cockpit(p, 3.9, 0.62, 0.56, 0.58, 4.6, '#3a3f47');
    b.both(() => {
      intake(p, [1.42, -0.12, 3.0], 0.44, 0.5, 4.4, s, 3);
      b.foil(
        [
          { x: 0.9, y: 0.02, z: 4.6, chord: 9.2, thick: 0.14 },
          { x: 1.8, y: 0.02, z: 2.3, chord: 7.2, thick: 0.16 },
          { x: 5.6, y: 0, z: -2.0, chord: 1.9, thick: 0.05 },
        ],
        s,
      );
      b.foil(
        [
          { x: 1.6, y: 0, z: -4.5, chord: 2.9, thick: 0.08 },
          { x: 3.8, y: -0.02, z: -6.5, chord: 1.3, thick: 0.03 },
        ],
        s,
      );
      b.foil(
        [
          { x: 1.5, y: 0.42, z: -2.9, chord: 3.4, thick: 0.1 },
          { x: 2.75, y: 2.75, z: -4.9, chord: 1.6, thick: 0.04 },
        ],
        tipped(s, c.trim, (_x, y) => y > 2.42 && y < 2.58),
        [0.88, -0.47, 0],
      );
      nozzle(p, 0.72, 0.02, -6.6, 0.6, true);
    });
    wheel(p.gear, 0, -0.6, 5.2, 0.32, true);
    p.gear.both(() => wheel(p.gear, 1.7, -0.5, -1.7, 0.42));
    lights(p, 5.6, 0, -2.4);
    return {
      engines: [
        [-0.72, 0.02, -7.4, 0.44],
        [0.72, 0.02, -7.4, 0.44],
      ],
      tip: [5.65, 0, -3.2],
    };
  },

  // Wings that sweep forward.
  valkyr(p, c) {
    const s = camo(c, 31.3, 0.3);
    const b = p.body;
    b.loft(
      [
        { z: 9.8, w: 0.02, h: 0.02, y: -0.1 },
        { z: 8.9, w: 0.2, h: 0.17, y: -0.07 },
        { z: 7.0, w: 0.5, h: 0.42, y: 0.02, p: 1.8 },
        { z: 4.6, w: 0.74, h: 0.68, y: 0.12, p: 1.9 },
        { z: 1.8, w: 1.18, h: 0.78, y: 0.08, p: 2.2 },
        { z: -2.4, w: 1.5, h: 0.74, y: 0.02, p: 2.6 },
        { z: -5.6, w: 1.4, h: 0.6, y: 0.02, p: 2.8 },
        { z: -7.0, w: 1.3, h: 0.5, y: 0.02, p: 2.8 },
      ],
      tipped(s, c.trim, (_x, _y, z) => z > 8.55),
      { sides: 28 },
    );
    b.loft(
      [
        { z: 2.2, w: 0.44, h: 0.46, y: 0.74 },
        { z: -1.4, w: 0.42, h: 0.4, y: 0.64 },
        { z: -5.8, w: 0.24, h: 0.2, y: 0.46 },
      ],
      s,
    );
    cockpit(p, 4.3, 0.76, 0.52, 0.62, 4.3, '#f4e9d8');
    b.both(() => {
      intake(p, [1.14, -0.22, 3.2], 0.44, 0.52, 4.4, s, 5);
      // Strake first, then the wing: its tip is ahead of its root.
      b.foil(
        [
          { x: 0.6, y: 0.1, z: 5.0, chord: 6.6, thick: 0.08 },
          { x: 1.9, y: 0.06, z: 0.6, chord: 5.2, thick: 0.1 },
        ],
        s,
      );
      b.foil(
        [
          { x: 1.3, y: 0.04, z: -0.4, chord: 4.6, thick: 0.16 },
          { x: 6.1, y: 0.12, z: 1.35, chord: 1.6, thick: 0.05 },
        ],
        tipped(s, c.trim, (x) => x > 5.8),
      );
      b.foil(
        [
          { x: 0.8, y: 0.36, z: 5.6, chord: 1.9, thick: 0.07 },
          { x: 2.7, y: 0.46, z: 4.3, chord: 0.8, thick: 0.03 },
        ],
        s,
      );
      b.foil(
        [
          { x: 1.4, y: -0.02, z: -4.7, chord: 2.6, thick: 0.08 },
          { x: 3.3, y: -0.12, z: -6.4, chord: 1.2, thick: 0.03 },
        ],
        s,
      );
      b.foil(
        [
          { x: 1.35, y: 0.42, z: -3.4, chord: 3.4, thick: 0.1 },
          { x: 2.2, y: 3.1, z: -5.8, chord: 1.4, thick: 0.04 },
        ],
        tipped(s, c.trim, (_x, y) => y > 2.4),
        [0.95, -0.3, 0],
      );
      store(p, [6.2, 0.12, 0.6], 2.7);
      b.box([0.1, 0.28, 1.4], [3.1, -0.14, -1.3], METAL);
      store(p, [3.1, -0.36, -1.1], 3.1, 0.12);
      nozzle(p, 0.7, 0.02, -7.05, 0.56);
    });
    wheel(p.gear, 0, -0.55, 5.5, 0.32, true);
    p.gear.both(() => wheel(p.gear, 1.65, -0.5, -2.1, 0.44));
    lights(p, 6.1, 0.12, 0.9);
    return {
      engines: [
        [-0.7, 0.02, -7.8, 0.47],
        [0.7, 0.02, -7.8, 0.47],
      ],
      tip: [6.2, 0.12, -0.4],
    };
  },
};

// ── Enemies ──────────────────────────────────────────────────────────────────

const FOE_COLORS: Record<FoeKind, Colors> = {
  balloon: { hull: '#e9e4d8', shade: '#c8432f', trim: '#f2b13c' },
  scout: { hull: '#a3a98d', shade: '#5f6b4a', trim: '#c23a2c' },
  fighter: { hull: '#9fb0bd', shade: '#4d6377', trim: '#c23a2c' },
  ace: { hull: '#565a63', shade: '#24262c', trim: '#ffb02e' },
  boss: { hull: '#b3202a', shade: '#4e0f15', trim: '#f4efe6' },
  bomber: { hull: '#8d9396', shade: '#575f63', trim: '#c23a2c' },
  ship: { hull: '#7f878e', shade: '#5a6269', trim: '#a3352b' },
  sam: { hull: '#8c8a6a', shade: '#5b5b41', trim: '#c23a2c' },
  radar: { hull: '#d9dcdd', shade: '#8f9698', trim: '#c23a2c' },
  bunker: { hull: '#a8a294', shade: '#79745f', trim: '#c23a2c' },
};

type FoeParts = (p: Parts, c: Colors) => Pick<Model, 'engines' | 'tip'>;

const still = { engines: [], tip: [0, 0, 0] } as const;

const FOE_PARTS: Record<FoeKind, FoeParts> = {
  balloon(p, c) {
    const b = p.body;
    const stripes: Skin = (x, y) => {
      const a = Math.atan2(y, x);
      return rgb(Math.floor((a / Math.PI) * 6 + 12) % 2 ? c.shade : c.hull);
    };
    b.moved([0, 0, 0], [-Math.PI / 2, 0, 0], () => b.ball([5.6, 5.6, 6], [0, 0, 0], stripes, 36));
    b.box([1.6, 1.2, 1.6], [0, -9.2, 0], '#6b4a2c', [1.1, 1.1]);
    b.both(() => {
      b.box([0.06, 4, 0.06], [0.75, -6.8, 0.75], '#3a2a1c');
      b.box([0.06, 4, 0.06], [0.75, -6.8, -0.75], '#3a2a1c');
    });
    return still;
  },

  scout(p, c) {
    const s = camo(c, 5);
    const b = p.body;
    b.loft(
      [
        { z: 6.4, w: 0.34, h: 0.34 },
        { z: 5.6, w: 0.52, h: 0.52 },
        { z: 2.6, w: 0.76, h: 0.76, y: 0.02 },
        { z: -1.8, w: 0.82, h: 0.78 },
        { z: -5.0, w: 0.6, h: 0.62, y: 0.06 },
      ],
      tipped(s, c.trim, (_x, _y, z) => z > 5.7),
      { cap: '#08090b' },
    );
    cockpit(p, 2.6, 0.68, 0.46, 0.54, 3.2, '#c23a2c');
    b.both(() => {
      b.foil(
        [
          { x: 0.6, y: -0.05, z: 2.4, chord: 3.6, thick: 0.12 },
          { x: 4.6, y: -0.2, z: -1.7, chord: 1.5, thick: 0.05 },
        ],
        tipped(s, c.trim, (x) => x > 4.1),
      );
      b.foil(
        [
          { x: 0.3, y: 0.95, z: -3.7, chord: 1.7, thick: 0.07 },
          { x: 2.1, y: 0.9, z: -5.0, chord: 0.8, thick: 0.03 },
        ],
        s,
      );
      store(p, [2.6, -0.55, -0.2], 2.4, 0.22, '#7d8468');
    });
    b.foil(
      [
        { x: 0, y: 0.5, z: -2.3, chord: 3, thick: 0.1 },
        { x: 0, y: 2.7, z: -4.6, chord: 1.3, thick: 0.04 },
      ],
      tipped(s, c.trim, (_x, y) => y > 2.1),
      [1, 0, 0],
    );
    nozzle(p, 0, 0.06, -5.1, 0.56);
    return { engines: [[0, 0.06, -5.85, 0.46]], tip: [4.6, -0.2, -2.6] };
  },

  fighter(p, c) {
    const s = camo(c, 9);
    const b = p.body;
    b.loft(
      [
        { z: 8.8, w: 0.02, h: 0.02, y: -0.12 },
        { z: 7.9, w: 0.26, h: 0.24, y: -0.08 },
        { z: 6.0, w: 0.52, h: 0.52, y: 0.04 },
        { z: 3.8, w: 0.7, h: 0.76, y: 0.16 },
        { z: 1.0, w: 1.0, h: 0.66, y: 0.16, p: 2.4 },
        { z: -3.6, w: 1.1, h: 0.44, y: 0.12, p: 2.6 },
        { z: -7.2, w: 0.3, h: 0.24, y: 0.08 },
      ],
      tipped(s, c.trim, (_x, _y, z) => z > 7.7),
    );
    cockpit(p, 4.1, 0.78, 0.5, 0.56, 3.6, '#c23a2c');
    b.both(() => {
      intake(p, [1.3, -0.42, 2.4], 0.46, 0.5, 3, s, 7);
      b.loft(
        [
          { z: 1.4, x: 1.28, y: -0.36, w: 0.52, h: 0.54, p: 4 },
          { z: -3.2, x: 1.3, y: -0.24, w: 0.6, h: 0.58 },
          { z: -6.2, x: 1.3, y: -0.12, w: 0.54, h: 0.54 },
        ],
        s,
      );
      b.foil(
        [
          { x: 0.6, y: 0.18, z: 4.4, chord: 7, thick: 0.1 },
          { x: 1.7, y: 0.14, z: 1.2, chord: 4.4, thick: 0.12 },
          { x: 5.6, y: 0.02, z: -2.0, chord: 1.6, thick: 0.05 },
        ],
        tipped(s, c.trim, (x) => x > 5.2),
      );
      b.foil(
        [
          { x: 1.7, y: -0.06, z: -4.2, chord: 2.7, thick: 0.08 },
          { x: 3.9, y: -0.1, z: -6.0, chord: 1.1, thick: 0.03 },
        ],
        s,
      );
      b.foil(
        [
          { x: 1.62, y: 0.3, z: -2.9, chord: 3.1, thick: 0.1 },
          { x: 1.86, y: 2.9, z: -4.9, chord: 1.4, thick: 0.04 },
        ],
        tipped(s, c.trim, (_x, y) => y > 2.3),
        [1, 0, 0],
      );
      store(p, [3.4, -0.32, -0.8], 3, 0.12);
      store(p, [5.65, 0.02, -2.4], 2.5);
      nozzle(p, 1.3, -0.12, -6.25, 0.52);
    });
    return {
      engines: [
        [-1.3, -0.12, -7, 0.43],
        [1.3, -0.12, -7, 0.43],
      ],
      tip: [5.65, 0.02, -3],
    };
  },

  ace(p, c) {
    return JET_PARTS.manta(p, c);
  },

  boss(p, c) {
    return JET_PARTS.valkyr(p, c);
  },

  bomber(p, c) {
    const s = camo(c, 15, 0.2);
    const b = p.body;
    b.loft(
      [
        { z: 14.6, w: 0.05, h: 0.05, y: -0.1 },
        { z: 13.6, w: 0.7, h: 0.66, y: 0 },
        { z: 11, w: 1.3, h: 1.34, y: 0.1 },
        { z: 6, w: 1.6, h: 1.62 },
        { z: -4, w: 1.6, h: 1.6 },
        { z: -10, w: 1.1, h: 1.14, y: 0.3 },
        { z: -14, w: 0.4, h: 0.44, y: 0.7 },
      ],
      s,
      { sides: 28 },
    );
    p.glass.box([1.9, 0.5, 0.7], [0, 0.95, 11.7], '#ffffff', [0.8, 0.6]);
    p.glass.ball([0.55, 0.5, 0.7], [0, 0.75, -13.9], '#ffffff', 12);
    b.both(() => {
      b.foil(
        [
          { x: 1.2, y: 0.5, z: 5.2, chord: 6.4, thick: 0.36 },
          { x: 14.4, y: 1.3, z: -4.6, chord: 2.2, thick: 0.1 },
        ],
        tipped(s, c.trim, (x) => x > 13.4),
      );
      b.foil(
        [
          { x: 0.5, y: 1.2, z: -10.4, chord: 3.4, thick: 0.16 },
          { x: 5.2, y: 1.6, z: -13.6, chord: 1.6, thick: 0.06 },
        ],
        s,
      );
      for (const [x, z] of [
        [5, 2.8],
        [9, -0.2],
      ] as const) {
        b.box([0.18, 1.1, 2.4], [x, 0.2 + x * 0.05, z - 0.8], METAL);
        b.lathe(
          [
            [2.0, 0.6],
            [1.5, 0.76],
            [-0.6, 0.72],
            [-2.0, 0.44],
          ],
          [x, -0.6 + x * 0.05, z],
          s,
        );
        b.lathe(
          [
            [0.02, 0.56],
            [-0.1, 0.56],
          ],
          [x, -0.6 + x * 0.05, z + 2.01],
          '#050608',
        );
        p.glow.lathe(
          [
            [0.02, 0.34],
            [-0.04, 0.34],
          ],
          [x, -0.6 + x * 0.05, z - 2.02],
          HOT,
        );
      }
    });
    b.foil(
      [
        { x: 0, y: 1, z: -8.4, chord: 5, thick: 0.2 },
        { x: 0, y: 6, z: -12.6, chord: 2.4, thick: 0.08 },
      ],
      tipped(s, c.trim, (_x, y) => y > 4.7),
      [1, 0, 0],
    );
    return {
      engines: [5, 9, -5, -9].map(
        (x) => [x, -0.6 + Math.abs(x) * 0.05, (Math.abs(x) === 5 ? 2.8 : -0.2) - 2.1, 0.3] as const,
      ),
      tip: [14.4, 1.3, -6],
    };
  },

  ship(p, c) {
    const b = p.body;
    const hull: Skin = (_x, y, z) =>
      y < 0.9 ? rgb('#5b2a24') : tint(c.hull, 0.92 + noise(z * 0.3, y) * 0.12);
    b.loft(
      [
        { z: 34, w: 0.1, h: 3.4, y: 3.4, p: 3 },
        { z: 28, w: 1.8, h: 3.2, y: 3, p: 3 },
        { z: 16, w: 4.2, h: 3, y: 2.4, p: 4 },
        { z: -10, w: 4.8, h: 2.9, y: 2, p: 5 },
        { z: -28, w: 4.2, h: 2.9, y: 2, p: 5 },
      ],
      hull,
    );
    b.box([7.4, 2.6, 26], [0, 6, -4], c.hull, [0.96, 0.98]);
    b.box([6.6, 3.4, 8], [0, 9, 4], c.hull, [0.86, 0.8]);
    b.box([5.4, 2.2, 5], [0, 11.7, 3.4], c.shade, [0.88, 0.86]);
    p.glow.box([5.6, 0.5, 0.1], [0, 11.7, 5.75], '#ffd9a0');
    b.box([4.4, 3.4, 5], [0, 9, -8], c.shade, [0.8, 0.7]);
    b.box([0.6, 9, 0.6], [0, 16, 2], METAL, [0.3, 0.3]);
    b.box([4.6, 0.3, 0.3], [0, 17.6, 2], METAL);
    b.ball([1.2, 1.2, 1.2], [0, 13.8, -7.6], '#d9dcdd', 14);
    // Gun turrets and missile tubes.
    for (const [z, turn] of [
      [19, 0],
      [-20, Math.PI],
    ] as const)
      b.moved([0, z > 0 ? 6.2 : 6, z], [0, turn, 0], () => {
        b.box([3, 1.7, 3.6], [0, 0.4, 0], c.shade, [0.8, 0.7]);
        b.lathe(
          [
            [5.6, 0.16],
            [0, 0.2],
          ],
          [0, 0.6, 1],
          DARK,
          8,
        );
      });
    b.both(() => {
      b.moved([2.6, 8, -14], [-0.5, 0.5, 0], () => {
        for (const y of [-0.4, 0.4])
          b.lathe(
            [
              [2, 0.36],
              [-2, 0.36],
            ],
            [0, y, 0],
            c.trim,
            10,
          );
      });
    });
    return still;
  },

  sam(p, c) {
    const b = p.body;
    b.prism(
      Array.from({ length: 8 }, (_, i) => {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        return [Math.sin(a) * 9.6, Math.cos(a) * 9.6] as const;
      }),
      -6,
      0.7,
      '#8e8b80',
    );
    b.box([5, 2, 7.6], [0, 1.8, 0], c.shade, [0.9, 0.94]);
    b.box([3.6, 2.2, 2.4], [0, 3.6, 2.4], c.hull, [0.8, 0.8]);
    b.moved([0, 4.4, -0.8], [-0.85, 0, 0], () => {
      b.box([4.6, 0.4, 5], [0, -0.5, 0.6], METAL);
      for (const x of [-1.6, -0.55, 0.55, 1.6])
        b.lathe(
          [
            [4.4, 0.02],
            [3.3, 0.36],
            [-2.6, 0.36],
          ],
          [x, 0.1, 0],
          tipped('#dfe2e4', c.trim, (_x, _y, z) => z > 3),
          10,
        );
    });
    b.box([0.3, 5, 0.3], [-6, 3, -3], METAL);
    b.moved([-6, 6, -3], [-0.3, 0.4, 0], () =>
      b.lathe(
        [
          [0.3, 1.9],
          [0, 0.4],
        ],
        [0, 0, 0],
        c.hull,
        18,
      ),
    );
    p.glow.ball([0.22, 0.22, 0.22], [-6, 6.8, -3], RED, 8);
    return still;
  },

  radar(p, c) {
    const b = p.body;
    b.box([16, 5, 12], [0, 0.6, 0], c.shade, [0.96, 0.96]);
    p.glow.box([9, 0.7, 0.1], [0, 1.6, 6.02], '#ffd9a0');
    b.box([4.4, 9, 4.4], [-3.4, 7, 0], c.hull, [0.7, 0.7]);
    b.moved([0, 0, 0], [-Math.PI / 2, 0, 0], () => b.ball([5, 5, 5], [-3.4, 0, 14], c.hull, 24));
    b.box([0.9, 11, 0.9], [5, 8, -1], METAL, [0.5, 0.5]);
    b.moved([5, 14, -1], [-0.35, 0.5, 0], () => {
      b.lathe(
        [
          [1.1, 4.2],
          [0.5, 2.8],
          [0, 0.5],
        ],
        [0, 0, 0],
        '#eceeef',
        24,
      );
      b.box([0.16, 0.16, 3], [0, 0, 1.6], METAL);
    });
    b.box([16.6, 0.6, 12.6], [0, 3.1, 0], c.trim);
    p.glow.ball([0.3, 0.3, 0.3], [5, 19.4, -1], RED, 8);
    return still;
  },

  bunker(p, c) {
    const b = p.body;
    b.box([22, 11, 17], [0, 0, 0], c.hull, [0.82, 0.78]);
    b.box([12.5, 6.4, 1], [0, 2.4, 8.1], '#3b3d3c', [0.96, 1]);
    for (let i = -2; i <= 2; i++) b.box([0.3, 6, 0.4], [i * 2.4, 2.4, 8.7], '#54575a');
    b.box([7, 2.4, 6], [0, 6.4, -1.5], c.shade, [0.8, 0.8]);
    b.box([0.24, 6, 0.24], [2.4, 10, -2], METAL);
    p.glow.ball([0.26, 0.26, 0.26], [2.4, 13.1, -2], RED, 8);
    p.glow.box([1, 0.5, 0.1], [-7.6, 3.4, 7.9], '#ffd9a0');
    p.glow.box([1, 0.5, 0.1], [7.6, 3.4, 7.9], '#ffd9a0');
    b.both(() => b.box([2.6, 1.6, 9], [13, -1.2, 5], '#b79c6b', [0.7, 0.96]));
    return still;
  },
};

function assemble(
  scene: Scene,
  name: string,
  draw: (p: Parts) => Pick<Model, 'engines' | 'tip'>,
): Model {
  const parts: Parts = { body: new Geo(), glass: new Geo(), glow: new Geo(), gear: new Geo() };
  const { engines, tip } = draw(parts);
  const mesh = (g: Geo, kind: string) => (g.empty ? null : g.build(`${name}-${kind}`, scene));
  return {
    body: parts.body.build(`${name}-body`, scene),
    glass: mesh(parts.glass, 'glass'),
    glow: mesh(parts.glow, 'glow'),
    gear: mesh(parts.gear, 'gear'),
    engines,
    tip,
  };
}

export const buildJet = (scene: Scene, id: JetId, paint: PaintDef): Model =>
  assemble(scene, id, (p) => JET_PARTS[id](p, paint));

export const buildFoe = (scene: Scene, kind: FoeKind): Model =>
  assemble(scene, `foe-${kind}`, (p) => FOE_PARTS[kind](p, FOE_COLORS[kind]));

/** A missile in flight. */
export function buildMissile(scene: Scene): Model {
  return assemble(scene, 'missile', (p) => {
    store(p, [0, 0, 0], 3.4, 0.17);
    p.glow.ball([0.16, 0.16, 0.3], [0, 0, -1.8], HOT, 8);
    return still;
  });
}

// ── The carrier ──────────────────────────────────────────────────────────────

/** The flight deck seen from above. */
export const DECK: readonly (readonly [number, number])[] = [
  [-8.5, 96],
  [8.5, 96],
  [13, 84],
  [17, 58],
  [19.5, 34],
  [19.5, -40],
  [16.5, -62],
  [16.5, -94],
  [-13, -94],
  [-21, -66],
  [-22.5, -10],
  [-20, 26],
  [-14, 48],
  [-12.5, 78],
];

export function buildCarrier(scene: Scene, deckY: number): { body: Mesh; glow: Mesh } {
  const b = new Geo();
  const g = new Geo();
  const grey = '#7c848c';
  const pale = '#959da4';
  const side: Skin = (_x, y, z) =>
    y < 0.7 ? rgb('#4d2622') : tint(grey, 0.86 + noise(z * 0.12, y * 0.4) * 0.22);
  b.loft(
    [
      { z: 99, w: 0.2, h: 5, y: 5, p: 3 },
      { z: 88, w: 4.4, h: 5.4, y: 4.6, p: 3 },
      { z: 62, w: 9.6, h: 5.6, y: 4.4, p: 4 },
      { z: 10, w: 13.4, h: 5.8, y: 4.2, p: 6 },
      { z: -70, w: 13, h: 5.8, y: 4.2, p: 6 },
      { z: -94, w: 11.6, h: 5.4, y: 4.6, p: 6 },
    ],
    side,
    { sides: 32 },
  );
  b.prism(DECK, deckY - 1.5, deckY - 0.06, grey);
  // Sponsons, lift openings and walkways under the edge of the deck.
  b.box([5, 3.4, 40], [-16.5, deckY - 3, -30], grey, [1.2, 1]);
  b.box([4, 3, 34], [15.4, deckY - 3, 2], grey, [1.3, 1]);
  for (const z of [-34, 30]) b.box([0.6, 4.6, 17], [13.7, 5.6, z], '#14171a');
  for (let z = -86; z < 80; z += 11)
    b.box([0.5, 0.5, 5], [-13.9 - (z < 40 ? 6 : 0), deckY - 2.4, z], pale);

  // The tower.
  const y = deckY;
  b.box([7.4, 7, 29], [13.4, y + 3.5, 12], pale, [0.96, 0.97]);
  b.box([6.6, 4, 19], [13.6, y + 9, 13], grey, [0.95, 0.94]);
  b.box([6.4, 3, 12], [13.7, y + 12.4, 15], pale, [0.92, 0.9]);
  b.box([3.8, 4.4, 7], [14, y + 9, -0.5], '#565d63', [0.8, 0.86]);
  b.box([7.4, 0.3, 13.4], [13.6, y + 14, 15], grey);
  // Bridge windows, with their frames.
  for (let z = 10; z < 20.5; z += 1.5) g.box([0.12, 0.95, 1.15], [10.5, y + 12.7, z], '#93794f');
  for (let x = 11.4; x < 16.4; x += 1.4) g.box([1.05, 0.95, 0.12], [x, y + 12.7, 20.75], '#93794f');
  for (let z = 6; z < 20; z += 2.2) g.box([0.12, 0.5, 0.9], [10.28, y + 9.5, z], '#7a6442');
  // Walkways with railings, vents, lockers and doors.
  for (const [h, w, d, z] of [
    [7, 8.2, 30, 12],
    [11, 7.4, 20.4, 13],
  ] as const) {
    b.box([w, 0.22, d], [13.4, y + h, z], METAL);
    for (const s of [-1, 1]) {
      b.box([0.07, 0.07, d], [13.4 + (s * w) / 2, y + h + 0.95, z], pale);
      for (let k = -d / 2; k <= d / 2; k += 3)
        b.box([0.07, 0.95, 0.07], [13.4 + (s * w) / 2, y + h + 0.5, z + k], pale);
    }
  }
  for (const [z, h] of [
    [2, 2.2],
    [8, 1.4],
    [15, 2.4],
    [22, 1.6],
  ] as const) {
    b.box([0.5, h, 2.4], [9.6, y + h / 2, z], z % 4 ? grey : '#6a7278', [0.9, 0.94]);
    b.box([0.12, 2, 1], [9.72, y + 4.8, z + 1.6], '#565d63');
  }
  for (let z = 1; z < 26; z += 2.4) g.box([0.1, 0.34, 0.5], [9.72, y + 5.7, z], '#6b5a3c');
  b.box([0.5, 5, 0.5], [10.2, y + 9, 24], pale);
  b.box([0.34, 7, 0.34], [10.4, y + 10, 25.4], pale);
  // Mast, dishes and aerials.
  b.box([1.1, 11, 1.1], [13.7, y + 19.4, 12], METAL, [0.45, 0.45]);
  for (const [h, w] of [
    [18, 6.4],
    [21, 4.4],
    [23.4, 2.6],
  ] as const)
    b.box([w, 0.22, 0.22], [13.7, y + h, 12], METAL);
  b.ball([1.5, 1.5, 1.5], [13.7, y + 15.8, 19], '#d9dcdd', 16);
  b.ball([1, 1, 1], [12, y + 15.2, 9], '#d9dcdd', 14);
  b.box([0.14, 6, 0.14], [16, y + 17, 9], METAL);
  // The hull number on the tower, landing lights, deck edge lights.
  g.ball([0.26, 0.26, 0.26], [13.7, y + 25.2, 12], RED, 8);
  for (let z = -90; z <= 84; z += 12) {
    const w = z < -60 ? 15.8 : z < 40 ? 18.8 : 13.4;
    g.ball([0.14, 0.12, 0.14], [w, deckY + 0.05, z], '#9fd0ff', 6);
    g.ball(
      [0.14, 0.12, 0.14],
      [-(z < -60 ? 14 : z < 30 ? 20 : 12.6), deckY + 0.05, z],
      '#9fd0ff',
      6,
    );
  }
  for (let i = -2; i <= 2; i++)
    g.ball([0.24, 0.24, 0.24], [-18 + i * 1.1, deckY + 1.2, -66], '#7dffa8', 8);
  b.box([6.4, 0.9, 0.5], [-18, deckY + 0.6, -65.6], DARK);
  // Tractors and crates.
  b.box([1.6, 1.1, 2.6], [15.6, deckY + 0.7, -26], '#d8b23c', [0.9, 0.7]);
  b.box([1.6, 1.1, 2.6], [15.2, deckY + 0.7, 33], '#d8b23c', [0.9, 0.7]);
  b.box([2, 1.4, 2], [16.4, deckY + 0.7, -7.6], '#5c6a4c');
  return { body: b.build('carrier', scene), glow: g.build('carrier-lights', scene) };
}

/** The top of the deck, with its markings laid over the whole outline. */
export function buildDeckTop(scene: Scene, deckY: number): Mesh {
  const g = new Geo();
  g.prism(DECK, deckY - 0.3, deckY, '#ffffff');
  const mesh = g.build('deck', scene);
  const at = mesh.getVerticesData('position')!;
  const uv: number[] = [];
  for (let i = 0; i < at.length; i += 3) uv.push((at[i]! + 24) / 48, (at[i + 2]! + 96) / 192);
  mesh.setVerticesData('uv', uv);
  return mesh;
}
