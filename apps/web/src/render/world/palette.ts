import { BIOME_IDS, type BiomeId, type GameData, type SeasonId } from '@frontier/game-data';

export type Rgb = readonly [number, number, number];

/** Parses `#rrggbb` into linear-ish 0–1 components (colours are authored for display). */
export function hexToRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 0xff) / 255, ((value >> 8) & 0xff) / 255, (value & 0xff) / 255];
}

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const scale = (c: Rgb, s: number): Rgb => [c[0] * s, c[1] * s, c[2] * s];

const AUTUMN: Rgb = [0.72, 0.5, 0.22];
const WINTER: Rgb = [0.88, 0.9, 0.94];
const SPRING: Rgb = [0.5, 0.78, 0.36];

type Foliage = 'grass' | 'broadleaf' | 'conifer' | 'bare' | 'water';

const FOLIAGE: Record<BiomeId, Foliage> = {
  lake: 'water',
  river: 'water',
  shore: 'bare',
  marsh: 'grass',
  grassland: 'grass',
  meadow: 'grass',
  forest: 'broadleaf',
  pineForest: 'conifer',
  rocky: 'bare',
  mountain: 'bare',
  snow: 'bare',
};

/** How strongly each season pulls a foliage type towards its seasonal colour. */
const SEASON_TINT: Record<SeasonId, { target: Rgb | null; amount: Record<Foliage, number> }> = {
  spring: {
    target: SPRING,
    amount: { grass: 0.15, broadleaf: 0.12, conifer: 0, bare: 0, water: 0 },
  },
  summer: { target: null, amount: { grass: 0, broadleaf: 0, conifer: 0, bare: 0, water: 0 } },
  autumn: {
    target: AUTUMN,
    amount: { grass: 0.35, broadleaf: 0.5, conifer: 0.08, bare: 0.05, water: 0 },
  },
  winter: {
    target: WINTER,
    amount: { grass: 0.6, broadleaf: 0.55, conifer: 0.35, bare: 0.45, water: 0 },
  },
};

/** Terrain colour of a biome in a season. */
export function biomeSeasonColor(data: GameData, biome: BiomeId, season: SeasonId): Rgb {
  const base = hexToRgb(data.biomes[biome].color);
  const tint = SEASON_TINT[season];
  const amount = tint.amount[FOLIAGE[biome]];
  return tint.target && amount > 0 ? mix(base, tint.target, amount) : base;
}

/** Per-biome colours for a season, indexed like `World.biome`. */
export function biomePalette(data: GameData, season: SeasonId): Rgb[] {
  return BIOME_IDS.map((id) => biomeSeasonColor(data, id, season));
}

/** Multiplier applied to vegetation models (canopies) in each season. */
export function foliageTint(season: SeasonId, kind: 'broadleaf' | 'conifer' | 'bush'): Rgb {
  const white: Rgb = [1, 1, 1];
  switch (season) {
    case 'spring':
      return kind === 'conifer' ? white : [0.95, 1.05, 0.9];
    case 'summer':
      return white;
    case 'autumn':
      return kind === 'conifer' ? [1, 0.97, 0.9] : [1.45, 0.95, 0.45];
    case 'winter':
      return kind === 'conifer' ? [1.05, 1.08, 1.12] : [1.25, 1.15, 1.1];
  }
}

/** Cheap deterministic per-tile hash in [0, 1), used for subtle colour variation. */
export function tileNoise(x: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
