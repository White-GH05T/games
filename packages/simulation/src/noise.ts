import type { Rng } from './rng.js';

export type Noise2D = (x: number, y: number) => number;

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function grad(hash: number, x: number, y: number): number {
  switch (hash & 7) {
    case 0:
      return x + y;
    case 1:
      return -x + y;
    case 2:
      return x - y;
    case 3:
      return -x - y;
    case 4:
      return x;
    case 5:
      return -x;
    case 6:
      return y;
    default:
      return -y;
  }
}

/**
 * Seeded 2D gradient (Perlin) noise in roughly [-1, 1]. Uses only arithmetic and floor,
 * so results are identical in every JavaScript engine.
 */
export function createNoise2D(rng: Rng): Noise2D {
  const p = rng.shuffle(Array.from({ length: 256 }, (_, i) => i));
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255] as number;

  return (x: number, y: number): number => {
    const xf = Math.floor(x);
    const yf = Math.floor(y);
    const xi = xf & 255;
    const yi = yf & 255;
    const dx = x - xf;
    const dy = y - yf;
    const u = fade(dx);
    const v = fade(dy);
    const aa = perm[(perm[xi] as number) + yi] as number;
    const ab = perm[(perm[xi] as number) + yi + 1] as number;
    const ba = perm[(perm[xi + 1] as number) + yi] as number;
    const bb = perm[(perm[xi + 1] as number) + yi + 1] as number;
    const value = lerp(
      lerp(grad(aa, dx, dy), grad(ba, dx - 1, dy), u),
      lerp(grad(ab, dx, dy - 1), grad(bb, dx - 1, dy - 1), u),
      v,
    );
    return Math.max(-1, Math.min(1, value));
  };
}

export interface FbmOptions {
  octaves: number;
  /** Frequency multiplier per octave (typically 2). */
  lacunarity?: number;
  /** Amplitude multiplier per octave (typically 0.5). */
  gain?: number;
}

/** Fractal Brownian motion: layered octaves of noise, normalized to roughly [-1, 1]. */
export function fbm(noise: Noise2D, x: number, y: number, options: FbmOptions): number {
  const { octaves, lacunarity = 2, gain = 0.5 } = options;
  let amplitude = 1;
  let frequency = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise(x * frequency, y * frequency) * amplitude;
    norm += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }
  return sum / norm;
}
