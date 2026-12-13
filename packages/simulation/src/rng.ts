/**
 * Deterministic pseudo-random numbers. The simulation must never call Math.random():
 * every random decision draws from a named, seeded stream so that the same seed and
 * the same commands always produce the same game.
 */

export type RngState = readonly [number, number, number, number];

/** cyrb128: hashes a string into four 32-bit seeds. */
export function hashToSeed(input: string): RngState {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < input.length; i++) {
    const k = input.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Small, fast generator (sfc32) with a 128-bit state that can be saved and restored. */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(state: RngState) {
    [this.a, this.b, this.c, this.d] = state;
    // Ensure the state is not all zeros, which would lock the generator.
    if ((this.a | this.b | this.c | this.d) === 0) this.d = 1;
  }

  static fromSeed(seed: string): Rng {
    const rng = new Rng(hashToSeed(seed));
    // Discard early outputs, which correlate weakly with the seed.
    for (let i = 0; i < 12; i++) rng.nextUint32();
    return rng;
  }

  nextUint32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    return this.nextUint32() / 4294967296;
  }

  /** Uniform integer in [min, max). */
  int(min: number, max: number): number {
    if (!(max > min)) throw new RangeError(`Rng.int: empty range [${min}, ${max})`);
    return min + Math.floor(this.next() * (max - min));
  }

  /** True with probability `p`. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('Rng.pick: empty array');
    return items[this.int(0, items.length)] as T;
  }

  /** In-place Fisher–Yates shuffle. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(0, i + 1);
      [items[i], items[j]] = [items[j] as T, items[i] as T];
    }
    return items;
  }

  getState(): RngState {
    return [this.a >>> 0, this.b >>> 0, this.c >>> 0, this.d >>> 0];
  }
}

/**
 * Independent named streams derived from one world seed. Each system draws from its own
 * stream, so adding a random call to one system does not change the outcomes of another.
 */
export class RngStreams {
  private readonly streams = new Map<string, Rng>();

  constructor(
    private readonly seed: string,
    restored: Readonly<Record<string, RngState>> = {},
  ) {
    for (const [name, state] of Object.entries(restored)) {
      this.streams.set(name, new Rng(state));
    }
  }

  get(name: string): Rng {
    let rng = this.streams.get(name);
    if (!rng) {
      rng = Rng.fromSeed(`${this.seed}::${name}`);
      this.streams.set(name, rng);
    }
    return rng;
  }

  /** Stream states keyed by name, sorted for stable serialization. */
  getState(): Record<string, RngState> {
    const out: Record<string, RngState> = {};
    for (const name of [...this.streams.keys()].sort()) {
      out[name] = (this.streams.get(name) as Rng).getState();
    }
    return out;
  }
}
