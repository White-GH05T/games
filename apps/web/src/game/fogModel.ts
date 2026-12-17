import { exploredIn } from '@frontier/simulation';

/**
 * What the client knows of the fog of war: one byte per tile, 1 where explored. Filled
 * from the snapshot's bitset and grown by every delta's newly explored tiles.
 */
export class FogModel {
  readonly explored: Uint8Array;
  /** Bumped whenever a tile is revealed. */
  revision = 0;

  constructor(readonly size: number) {
    this.explored = new Uint8Array(size * size);
  }

  /** Replaces everything known with a snapshot's bitset. */
  load(words: readonly number[]): void {
    for (let i = 0; i < this.explored.length; i++) this.explored[i] = exploredIn(words, i) ? 1 : 0;
    this.revision++;
  }

  /** Marks tiles explored; returns those that were not already. */
  reveal(tiles: readonly number[]): number[] {
    const fresh: number[] = [];
    for (const i of tiles) {
      if (this.explored[i] === 1) continue;
      this.explored[i] = 1;
      fresh.push(i);
    }
    if (fresh.length > 0) this.revision++;
    return fresh;
  }

  isExplored(tile: number): boolean {
    return this.explored[tile] === 1;
  }
}
