import { describe, expect, it } from 'vitest';
import { NavGrid, Pathfinder } from './navigation.js';
import { positionAt, segmentAt, type Route } from './routes.js';

/** Builds a grid from rows: '.' grass, '~' rough (cost 60), '#' blocked. */
function grid(rows: string[]): NavGrid {
  const n = rows.length;
  const cost = new Uint8Array(n * n);
  rows.forEach((row, z) =>
    [...row].forEach((c, x) => {
      cost[z * n + x] = c === '#' ? 0 : c === '~' ? 60 : 10;
    }),
  );
  return new NavGrid(cost, n, 'test');
}

const xy = (g: NavGrid, path: number[] | null) =>
  path?.map((i) => [i % g.size, Math.floor(i / g.size)]) ?? null;

describe('Pathfinder', () => {
  const finder = new Pathfinder();

  it('walks around walls without cutting corners', () => {
    const g = grid(['.....', '.###.', '.#...', '.#.#.', '.....']);
    const { path } = finder.find(g, 0, { x0: 2, z0: 2, x1: 2, z1: 2 }, 1000);
    const tiles = xy(g, path)!;
    expect(tiles[0]).toEqual([0, 0]);
    expect(tiles.at(-1)).toEqual([2, 2]);
    // Every step is to a neighbour, onto open ground, and diagonals never squeeze past walls.
    for (let i = 1; i < tiles.length; i++) {
      const [x0, z0] = tiles[i - 1]!;
      const [x1, z1] = tiles[i]!;
      expect(Math.max(Math.abs(x1! - x0!), Math.abs(z1! - z0!))).toBe(1);
      expect(g.passable(z1! * 5 + x1!)).toBe(true);
      if (x1 !== x0 && z1 !== z0) {
        expect(g.passable(z0! * 5 + x1!) && g.passable(z1! * 5 + x0!)).toBe(true);
      }
    }
  });

  it('crosses rough ground only when going round costs more', () => {
    const g = grid(['.....', '~~~~.', '.....', '.....', '.....']);
    const { path } = finder.find(g, 0, { x0: 0, z0: 2, x1: 0, z1: 2 }, 1000);
    // One rough tile (60 + 10) is cheaper than going round the strip (about 88).
    expect(xy(g, path)).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);
    // Three rough tiles (190) are dearer than the long way round (about 108).
    const wide = grid(['.....', '~~~~.', '~~~~.', '~~~~.', '.....']);
    const around = finder.find(wide, 0, { x0: 0, z0: 4, x1: 0, z1: 4 }, 1000);
    expect(xy(wide, around.path)!.some(([x]) => x === 4)).toBe(true);
  });

  it('ends anywhere in the goal area and may start on blocked ground', () => {
    const g = grid(['#....', '.....', '.....', '.....', '.....']);
    const { path } = finder.find(g, 0, { x0: 0, z0: 0, x1: 4, z1: 1 }, 1000);
    // The start tile is blocked, so the walk ends on the nearest open goal tile.
    expect(xy(g, path)).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });

  it('gives up when the goal is walled off or the search grows too large', () => {
    const g = grid(['.....', '.###.', '.#.#.', '.###.', '.....']);
    const sealed = finder.find(g, 0, { x0: 2, z0: 2, x1: 2, z1: 2 }, 1000);
    expect(sealed.path).toBeNull();
    expect(sealed.expanded).toBeGreaterThan(0);
    const open = grid(['.....', '.....', '.....', '.....', '.....']);
    expect(finder.find(open, 0, { x0: 4, z0: 4, x1: 4, z1: 4 }, 2).path).toBeNull();
  });

  it('is deterministic and reusable across grids', () => {
    const g = grid(['.....', '.....', '.....', '.....', '.....']);
    const a = finder.find(g, 0, { x0: 4, z0: 4, x1: 4, z1: 4 }, 1000).path;
    finder.find(grid(['...', '...', '...']), 0, { x0: 2, z0: 2, x1: 2, z1: 2 }, 100);
    expect(new Pathfinder().find(g, 0, { x0: 4, z0: 4, x1: 4, z1: 4 }, 1000).path).toEqual(a);
  });
});

describe('routes', () => {
  const route: Route = {
    start: 10,
    points: [0, 0, 1000, 0, 1000, 2000],
    times: [0, 4000, 12_000],
    arrive: 22,
  };

  it('interpolates position between waypoints by time', () => {
    expect(positionAt(route, 5)).toEqual({ x: 0, z: 0 });
    expect(positionAt(route, 12)).toEqual({ x: 500, z: 0 });
    expect(positionAt(route, 14)).toEqual({ x: 1000, z: 0 });
    expect(positionAt(route, 18)).toEqual({ x: 1000, z: 1000 });
    expect(positionAt(route, 30)).toEqual({ x: 1000, z: 2000 });
  });

  it('reports the segment being walked', () => {
    expect(segmentAt(route, 9)).toBe(-1);
    expect(segmentAt(route, 11)).toBe(0);
    expect(segmentAt(route, 15)).toBe(1);
    expect(segmentAt(route, 23)).toBe(-1);
  });
});
