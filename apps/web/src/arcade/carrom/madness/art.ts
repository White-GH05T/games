import { COIN_R, STRIKER_R } from '../physics';
import { FRAME, onLine, outline, POCKET_R, type Board, type Point } from './board';
import { CROWN, STONE_R, STRIKER } from './sim';
import type { TaskKind } from './powers';

export interface CoinColor {
  id: string;
  name: string;
  /** Lit, middle and shaded part of the face, and the edge. */
  face: readonly [string, string, string];
  edge: string;
  ring: string;
  /** For names, lines and glows on dark ground. */
  accent: string;
}

/** The colours a player can pick from. The order is stored in saves: only add at the end. */
export const COLORS: readonly CoinColor[] = [
  {
    id: 'ruby',
    name: 'Ruby',
    face: ['#ff8b8f', '#ee2f42', '#a80d22'],
    edge: '#6b0714',
    ring: 'rgba(255,225,225,0.5)',
    accent: '#ff5a68',
  },
  {
    id: 'orange',
    name: 'Orange',
    face: ['#ffc08a', '#ff7a1c', '#c24a00'],
    edge: '#7a2d00',
    ring: 'rgba(255,235,215,0.5)',
    accent: '#ff8f3d',
  },
  {
    id: 'lime',
    name: 'Lime',
    face: ['#d6ff9e', '#7ddb2c', '#3f9208'],
    edge: '#245a02',
    ring: 'rgba(30,70,0,0.45)',
    accent: '#93e64a',
  },
  {
    id: 'jade',
    name: 'Jade',
    face: ['#8ff5dc', '#0fbf9f', '#04765f'],
    edge: '#02463a',
    ring: 'rgba(225,255,248,0.45)',
    accent: '#2fd9b8',
  },
  {
    id: 'sky',
    name: 'Sky',
    face: ['#c9f0ff', '#45c1ff', '#0e7fc4'],
    edge: '#054c7a',
    ring: 'rgba(255,255,255,0.55)',
    accent: '#5cc8ff',
  },
  {
    id: 'royal',
    name: 'Royal',
    face: ['#93a8ff', '#3553f2', '#1525a0'],
    edge: '#0b1560',
    ring: 'rgba(225,230,255,0.45)',
    accent: '#7088ff',
  },
  {
    id: 'violet',
    name: 'Violet',
    face: ['#dcb8ff', '#9a45f5', '#5a14a8'],
    edge: '#340868',
    ring: 'rgba(245,230,255,0.45)',
    accent: '#b47aff',
  },
  {
    id: 'pink',
    name: 'Pink',
    face: ['#ffd3ec', '#ff6fc0', '#c92f86'],
    edge: '#7c1150',
    ring: 'rgba(255,255,255,0.55)',
    accent: '#ff86cb',
  },
  {
    id: 'ivory',
    name: 'Ivory',
    face: ['#ffffff', '#f3ead6', '#cdbb94'],
    edge: '#8f7c52',
    ring: 'rgba(140,110,60,0.55)',
    accent: '#f6ecd6',
  },
  {
    id: 'onyx',
    name: 'Onyx',
    face: ['#6e6e78', '#26262c', '#0c0c10'],
    edge: '#000000',
    ring: 'rgba(255,255,255,0.6)',
    accent: '#a3a6b5',
  },
];

/** What every coin looks like in a blackout. */
const HIDDEN: CoinColor = {
  id: 'hidden',
  name: 'Hidden',
  face: ['#7d8496', '#4b5164', '#2c3040'],
  edge: '#161925',
  ring: 'rgba(255,255,255,0.18)',
  accent: '#7d8496',
};

const GOLD = '#e9c274';
const CROWN_FACE = ['#fff6c4', '#ffc83a', '#c98500'] as const;

export const colorOf = (i: number): CoinColor => COLORS[i] ?? COLORS[0]!;

function trace(ctx: CanvasRenderingContext2D, points: readonly Point[]) {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

const ART_PX = 1500;

/** The board with its frame, painted once per game. It is drawn centred, `span` units wide. */
export interface BoardArt {
  canvas: HTMLCanvasElement;
  span: number;
}

export function paintBoard(board: Board, colors: readonly number[]): BoardArt {
  const rim = outline(board, FRAME, 46);
  const reach = Math.max(...rim.map((p) => Math.hypot(p.x, p.y))) + 26;
  const span = reach * 2;
  const canvas = document.createElement('canvas');
  canvas.width = ART_PX;
  canvas.height = ART_PX;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(ART_PX / span, ART_PX / span);
  ctx.translate(reach, reach);

  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // Frame: dark walnut with a soft shadow around it.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 40;
  trace(ctx, rim);
  ctx.fillStyle = '#3b2216';
  ctx.fill();
  ctx.restore();
  ctx.save();
  trace(ctx, rim);
  ctx.clip();
  const wood = ctx.createRadialGradient(0, 0, reach * 0.35, 0, 0, reach);
  wood.addColorStop(0, '#6b412a');
  wood.addColorStop(0.7, '#4c2c1b');
  wood.addColorStop(1, '#331b10');
  ctx.fillStyle = wood;
  ctx.fillRect(-reach, -reach, span, span);
  for (let i = 0; i < 90; i++) {
    ctx.strokeStyle = `rgba(20,8,2,${0.08 + rand() * 0.14})`;
    ctx.lineWidth = 0.8 + rand() * 2;
    const r = reach * (0.3 + rand() * 0.8);
    ctx.beginPath();
    ctx.arc(rand() * 60 - 30, rand() * 60 - 30, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  // Polished edges.
  ctx.lineJoin = 'round';
  trace(ctx, outline(board, FRAME - 3, 43));
  ctx.strokeStyle = 'rgba(255,214,160,0.32)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Every player's side of the frame carries their colour.
  board.seats.forEach((seat, i) => {
    const { accent } = colorOf(colors[i]!);
    const at = seat.far + 88 + FRAME * 0.5;
    const half = seat.half + 26;
    const end = (s: number) => ({
      x: seat.out.x * at + seat.right.x * s,
      y: seat.out.y * at + seat.right.y * s,
    });
    const [a, b] = [end(-half), end(half)];
    ctx.lineCap = 'round';
    for (const [style, width] of [
      ['rgba(0,0,0,0.5)', 17],
      [accent, 11],
    ] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  });

  // Cushion and playing surface: midnight lacquer with gold inlay.
  trace(ctx, outline(board, 8, 12));
  ctx.fillStyle = '#120a08';
  ctx.fill();
  const surface = outline(board, 0, 4);
  ctx.save();
  trace(ctx, surface);
  ctx.clip();
  const base = ctx.createRadialGradient(0, 0, 40, 0, 0, reach * 0.95);
  base.addColorStop(0, '#36415f');
  base.addColorStop(0.55, '#28314b');
  base.addColorStop(1, '#1a2136');
  ctx.fillStyle = base;
  ctx.fillRect(-reach, -reach, span, span);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.012 + rand() * 0.022})`;
    ctx.beginPath();
    ctx.arc((rand() - 0.5) * span, (rand() - 0.5) * span, 0.8 + rand() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Shade under the cushions.
  for (const [width, alpha] of [
    [44, 0.13],
    [26, 0.17],
    [12, 0.24],
  ] as const) {
    trace(ctx, surface);
    ctx.strokeStyle = `rgba(0,0,0,${alpha})`;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.restore();

  // Shooting lines, in their owner's colour.
  board.seats.forEach((seat, i) => {
    const color = colorOf(colors[i]!);
    const a = onLine(seat, -seat.half);
    const b = onLine(seat, seat.half);
    const angle = Math.atan2(seat.right.y, seat.right.x);
    ctx.save();
    ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.roundRect(
      -seat.half - STRIKER_R,
      -STRIKER_R,
      (seat.half + STRIKER_R) * 2,
      STRIKER_R * 2,
      STRIKER_R,
    );
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fill();
    ctx.strokeStyle = GOLD;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();
    for (const p of [a, b]) {
      ctx.fillStyle = color.accent;
      ctx.beginPath();
      ctx.arc(p.x, p.y, STRIKER_R - 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  });

  // Guides to the pockets.
  ctx.strokeStyle = GOLD;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.8;
  for (const p of board.pockets) {
    const far = Math.hypot(p.x, p.y);
    const at = (d: number) => [(p.x / far) * (far - d), (p.y / far) * (far - d)] as const;
    ctx.beginPath();
    ctx.moveTo(...at(52));
    ctx.lineTo(...at(118));
    ctx.stroke();
  }
  // Centre rings and a star with a point for every player.
  ctx.globalAlpha = 0.6;
  const ring = Math.min(150, board.seats[0]!.far * 0.72);
  for (const [r, width] of [
    [ring, 2.4],
    [ring - 9, 1],
  ] as const) {
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.5;
  const points = board.players === 2 ? 4 : board.players;
  const tip = ring - 22;
  for (let i = 0; i < points; i++) {
    const a = -Math.PI / 2 + (i / points) * Math.PI * 2;
    for (const [side, shade] of [
      [a - Math.PI / points, GOLD],
      [a + Math.PI / points, '#8a6a34'],
    ] as const) {
      trace(ctx, [
        { x: 0, y: 0 },
        { x: Math.cos(a) * tip, y: Math.sin(a) * tip },
        { x: Math.cos(side) * tip * 0.34, y: Math.sin(side) * tip * 0.34 },
      ]);
      ctx.fillStyle = shade;
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  for (const p of board.pockets) drawHole(ctx, p, GOLD);
  return { canvas, span };
}

/** A pocket with a metal rim. */
export function drawHole(ctx: CanvasRenderingContext2D, p: Point, rim: string) {
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(p.x, p.y, POCKET_R + 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.arc(p.x, p.y, POCKET_R + 3, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, POCKET_R + 1);
  g.addColorStop(0, '#000');
  g.addColorStop(0.75, '#050508');
  g.addColorStop(1, '#1d1a22');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(p.x, p.y, POCKET_R + 1, 0, Math.PI * 2);
  ctx.fill();
}

const EDGE = 3.6;

/** Paints a coin, the crown or the striker around (0, 0) with radius `r`. */
function paintDisc(ctx: CanvasRenderingContext2D, look: string, r: number) {
  const striker = look === 'striker';
  const crown = look === 'crown';
  const color = look === 'hidden' ? HIDDEN : colorOf(Number(look));
  const face = striker
    ? (['#ffffff', '#c3cee4', '#6d7a98'] as const)
    : crown
      ? CROWN_FACE
      : color.face;
  ctx.fillStyle = striker ? '#2d3750' : crown ? '#7a4d00' : color.edge;
  ctx.beginPath();
  ctx.arc(0, EDGE, r, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(-r * 0.4, -r * 0.45, r * 0.1, 0, 0, r);
  g.addColorStop(0, face[0]);
  g.addColorStop(0.55, face[1]);
  g.addColorStop(1, face[2]);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  if (striker) {
    ctx.strokeStyle = '#33405f';
    ctx.lineWidth = r * 0.09;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
    ctx.stroke();
    // A lightning bolt.
    ctx.fillStyle = '#27314d';
    trace(
      ctx,
      [
        [0.14, -0.62],
        [-0.4, 0.1],
        [-0.04, 0.1],
        [-0.14, 0.62],
        [0.4, -0.1],
        [0.04, -0.1],
      ].map(([x, y]) => ({ x: x! * r, y: y! * r })),
    );
    ctx.fill();
  } else if (crown) {
    ctx.fillStyle = '#7a4300';
    trace(
      ctx,
      [
        [-0.58, 0.4],
        [-0.62, -0.32],
        [-0.27, 0],
        [0, -0.52],
        [0.27, 0],
        [0.62, -0.32],
        [0.58, 0.4],
      ].map(([x, y]) => ({ x: x! * r, y: y! * r })),
    );
    ctx.fill();
  } else {
    ctx.strokeStyle = color.ring;
    ctx.lineWidth = r * 0.09;
    for (const k of [0.72, 0.4]) {
      ctx.beginPath();
      ctx.arc(0, 0, r * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (color.id === 'onyx') {
      // Black needs a light rim to stand out from the dark board.
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = r * 0.08;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.32, -r * 0.45, r * 0.4, r * 0.17, -0.5, 0, Math.PI * 2);
  ctx.fill();
}

/** Discs painted once at the size they are shown, so that a full board stays quick to draw. */
export class DiscArt {
  private readonly cache = new Map<string, HTMLCanvasElement>();
  private px = 1;

  /** `px` is how many screen pixels a board unit takes. */
  resize(px: number) {
    if (Math.abs(px - this.px) < 0.001) return;
    this.px = px;
    this.cache.clear();
  }

  draw(
    ctx: CanvasRenderingContext2D,
    owner: number,
    color: number | 'hidden',
    at: Point,
    r: number,
    { shadow = true } = {},
  ) {
    const look = owner === STRIKER ? 'striker' : owner === CROWN ? 'crown' : String(color);
    const key = `${look}:${r}`;
    const half = r + EDGE + 2;
    let art = this.cache.get(key);
    if (!art) {
      art = document.createElement('canvas');
      art.width = art.height = Math.max(4, Math.ceil(half * 2 * this.px));
      const c = art.getContext('2d')!;
      c.scale(art.width / (half * 2), art.width / (half * 2));
      c.translate(half, half);
      paintDisc(c, look, r);
      this.cache.set(key, art);
    }
    if (shadow) {
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.arc(at.x + 2, at.y + EDGE + 4, r * 1.01, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.drawImage(art, at.x - half, at.y - half, half * 2, half * 2);
  }
}

/** A boulder; `seed` gives every stone its own shape. */
export function drawStone(ctx: CanvasRenderingContext2D, p: Point, seed: number) {
  const shape = (k: number, dy = 0) =>
    Array.from({ length: 9 }, (_, i) => {
      const a = (i / 9) * Math.PI * 2 + seed;
      const r = STONE_R * k * (0.92 + 0.1 * Math.sin(i * 2.7 + seed * 5));
      return { x: p.x + Math.cos(a) * r, y: p.y + dy + Math.sin(a) * r };
    });
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  trace(ctx, shape(1.06, 7));
  ctx.fill();
  trace(ctx, shape(1, 3.5));
  ctx.fillStyle = '#2f333d';
  ctx.fill();
  const g = ctx.createRadialGradient(p.x - 7, p.y - 9, 2, p.x, p.y, STONE_R * 1.1);
  g.addColorStop(0, '#c9ced9');
  g.addColorStop(0.5, '#8a909e');
  g.addColorStop(1, '#565b68');
  trace(ctx, shape(1));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,22,30,0.45)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(p.x - 9, p.y + 3);
  ctx.lineTo(p.x - 1, p.y - 2);
  ctx.lineTo(p.x + 3, p.y + 9);
  ctx.moveTo(p.x - 1, p.y - 2);
  ctx.lineTo(p.x + 8, p.y - 9);
  ctx.stroke();
}

/** A steel plate over a pocket. */
export function drawLid(ctx: CanvasRenderingContext2D, p: Point) {
  const r = POCKET_R + 6;
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.arc(p.x + 1, p.y + 4, r, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createLinearGradient(p.x - r, p.y - r, p.x + r, p.y + r);
  g.addColorStop(0, '#dfe6f2');
  g.addColorStop(0.5, '#8d97ab');
  g.addColorStop(1, '#565f73');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2c3242';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.lineCap = 'round';
  ctx.lineWidth = 6.5;
  ctx.strokeStyle = '#d5293a';
  const k = r * 0.46;
  ctx.beginPath();
  ctx.moveTo(p.x - k, p.y - k);
  ctx.lineTo(p.x + k, p.y + k);
  ctx.moveTo(p.x + k, p.y - k);
  ctx.lineTo(p.x - k, p.y + k);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

export const TASK_COLORS: Record<TaskKind, string> = {
  pot: '#ffd84d',
  bank: '#7ce8ff',
  corner: '#ff9b54',
  combo: '#d79bff',
};

/** The sign that floats over a coin with a task. */
export function drawTask(ctx: CanvasRenderingContext2D, p: Point, kind: TaskKind, pulse: number) {
  const color = TASK_COLORS[kind];
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.55 + pulse * 0.45;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(p.x, p.y, COIN_R + 4 + pulse * 2.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  const y = p.y - COIN_R - 15;
  const r = 14.5;
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(10,12,24,0.85)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(p.x, y, r, Math.PI * 0.72, Math.PI * 2.28);
  ctx.lineTo(p.x, y + r * 1.42);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1a1426';
  ctx.strokeStyle = '#1a1426';
  if (kind === 'pot') {
    trace(
      ctx,
      Array.from({ length: 10 }, (_, i) => {
        const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
        const s = i % 2 === 0 ? 9.5 : 4.2;
        return { x: p.x + Math.cos(a) * s, y: y + Math.sin(a) * s };
      }),
    );
    ctx.fill();
  } else if (kind === 'combo') {
    ctx.beginPath();
    ctx.arc(p.x - 4.6, y, 4.4, 0, Math.PI * 2);
    ctx.arc(p.x + 4.6, y, 4.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'corner') drawFlagSign(ctx, p.x - 4, y + 8, 0.75);
  else {
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x - 8, y + 6);
    ctx.lineTo(p.x, y - 6);
    ctx.lineTo(p.x + 8, y + 6);
    ctx.stroke();
  }
}

function drawFlagSign(ctx: CanvasRenderingContext2D, x: number, y: number, k: number) {
  ctx.fillRect(x - 1.4 * k, y - 22 * k, 2.8 * k, 22 * k);
  ctx.beginPath();
  ctx.moveTo(x, y - 22 * k);
  ctx.lineTo(x + 15 * k, y - 16.5 * k);
  ctx.lineTo(x, y - 11 * k);
  ctx.closePath();
  ctx.fill();
}

/** Marks the corner a task coin has to go to. */
export function drawFlag(ctx: CanvasRenderingContext2D, p: Point, pulse: number) {
  ctx.strokeStyle = TASK_COLORS.corner;
  ctx.globalAlpha = 0.5 + pulse * 0.5;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(p.x, p.y, POCKET_R + 9 + pulse * 3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = TASK_COLORS.corner;
  drawFlagSign(ctx, p.x - 3, p.y + 6, 1.7);
}
