/**
 * Boards for Madness Carrom: a rectangle for two players, then one side more for each player,
 * up to an octagon. Units are millimetres, as on the square board; the centre is at (0, 0).
 */

export interface Point {
  x: number;
  y: number;
}

/** A straight cushion: points on the board have `x * nx + y * ny` below `d`. */
export interface Wall {
  nx: number;
  ny: number;
  d: number;
}

/** Where a player shoots from. */
export interface SeatLine {
  /** Points from the centre towards the player. */
  out: Point;
  /** Along the line, to the player's right. */
  right: Point;
  /** Distance of the line from the centre. */
  far: number;
  /** The striker can go this far to either side of the middle. */
  half: number;
}

export interface Board {
  players: number;
  walls: Wall[];
  pockets: Point[];
  seats: SeatLine[];
}

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const FRAME = 54;
export const POCKET_R = 25;
/** Pocket centres are this far from both cushions they sit between. */
const POCKET_INSET = 24;
/** Shooting lines are this far from the cushion behind them. */
export const LINE_OFFSET = 88;
/** Keeps the ends of neighbouring shooting lines apart. */
const LINE_END = 118;

const RECTANGLE = { x: 300, y: 440 };
/** Distance from the centre to each cushion. */
const SIZE: Record<number, number> = { 3: 262, 4: 350, 5: 385, 6: 405, 7: 420, 8: 430 };

export const SHAPE_NAMES: Record<number, string> = {
  2: 'Rectangle',
  3: 'Triangle',
  4: 'Square',
  5: 'Pentagon',
  6: 'Hexagon',
  7: 'Heptagon',
  8: 'Octagon',
};

function wallsFor(players: number): Wall[] {
  if (players === 2)
    return [
      { nx: 0, ny: 1, d: RECTANGLE.y },
      { nx: -1, ny: 0, d: RECTANGLE.x },
      { nx: 0, ny: -1, d: RECTANGLE.y },
      { nx: 1, ny: 0, d: RECTANGLE.x },
    ];
  return Array.from({ length: players }, (_, i) => {
    // The first side is at the bottom, the others follow clockwise.
    const a = Math.PI / 2 + (i / players) * Math.PI * 2;
    return { nx: Math.cos(a), ny: Math.sin(a), d: SIZE[players]! };
  });
}

/** The board's corners once its walls are moved outwards by `grow`. */
export function cornersOf(walls: readonly Wall[], grow = 0): Point[] {
  return walls.map((a, i) => {
    const b = walls[(i + 1) % walls.length]!;
    const det = a.nx * b.ny - a.ny * b.nx;
    const da = a.d + grow;
    const db = b.d + grow;
    return { x: (da * b.ny - db * a.ny) / det, y: (a.nx * db - b.nx * da) / det };
  });
}

/** Half the length of side `i`, measured `depth` in from the cushion. */
function halfLength(walls: readonly Wall[], i: number, depth: number): number {
  const inner = walls.map((w, j) => (j === i ? { ...w, d: w.d - depth } : w));
  const corners = cornersOf(inner);
  const a = corners[i]!;
  const b = corners[(i + walls.length - 1) % walls.length]!;
  return Math.hypot(a.x - b.x, a.y - b.y) / 2;
}

export function makeBoard(players: number): Board {
  const walls = wallsFor(players);
  const seats = walls.flatMap((w, i): SeatLine[] => {
    if (players === 2 && i % 2 === 1) return [];
    const next = walls[(i + 1) % walls.length]!;
    // How squarely the neighbouring cushion meets this one.
    const sin = Math.abs(w.nx * next.ny - w.ny * next.nx);
    return [
      {
        out: { x: w.nx, y: w.ny },
        right: { x: w.ny, y: -w.nx },
        far: w.d - LINE_OFFSET,
        half: Math.min(235, halfLength(walls, i, LINE_OFFSET) - LINE_END / sin),
      },
    ];
  });
  return { players, walls, seats, pockets: cornersOf(walls, -POCKET_INSET) };
}

/** A place on a player's line, `s` to their right of the middle. */
export function onLine(seat: SeatLine, s: number): Point {
  return {
    x: seat.out.x * seat.far + seat.right.x * s,
    y: seat.out.y * seat.far + seat.right.y * s,
  };
}

/** How deep inside the board a point is: its distance from the nearest cushion. */
export function depthOf(board: Board, p: Point): number {
  return Math.min(...board.walls.map((w) => w.d - p.x * w.nx - p.y * w.ny));
}

/** The board's outline moved outwards by `grow`, with corners rounded to radius `r`. */
export function outline(board: Board, grow: number, r: number): Point[] {
  const corners = cornersOf(board.walls, grow);
  const out: Point[] = [];
  corners.forEach((c, i) => {
    const w = board.walls[i]!;
    const v = board.walls[(i + 1) % board.walls.length]!;
    // The middle of the rounding is `r` in from both sides.
    const sum = 1 + w.nx * v.nx + w.ny * v.ny;
    const mx = c.x - ((w.nx + v.nx) / sum) * r;
    const my = c.y - ((w.ny + v.ny) / sum) * r;
    const from = Math.atan2(w.ny, w.nx);
    let sweep = Math.atan2(v.ny, v.nx) - from;
    if (sweep < 0) sweep += Math.PI * 2;
    for (let k = 0; k <= 10; k++) {
      const a = from + (sweep * k) / 10;
      out.push({ x: mx + Math.cos(a) * r, y: my + Math.sin(a) * r });
    }
  });
  return out;
}
