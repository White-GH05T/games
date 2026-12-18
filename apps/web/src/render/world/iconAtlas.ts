import {
  MAX_BADGE_WORKERS,
  PROGRESS_STEPS,
  RESOURCE_ICONS,
  STATUS_ICONS,
  type IconId,
  type ResourceIcon,
  type StatusIcon,
} from './iconModel';

/*
 * The floating icons' sprite atlas, drawn once with Canvas 2D: every icon is a dark round
 * badge with a coloured rim and a simple glyph, so they read alike at any zoom and over
 * any ground.
 */

export const ICON_CELL = 64;
export const ICON_COLUMNS = 8;

const ALL_IDS: IconId[] = [
  ...RESOURCE_ICONS,
  ...STATUS_ICONS,
  ...Array.from({ length: PROGRESS_STEPS }, (_, i) => `progress${i}` as IconId),
];
for (let m = 1; m <= MAX_BADGE_WORKERS; m++) {
  for (let k = 0; k <= m; k++) ALL_IDS.push(`workers${k}of${m}`);
}

/** Atlas cell of each icon. */
export const ICON_CELLS: ReadonlyMap<IconId, number> = new Map(ALL_IDS.map((id, i) => [id, i]));
export const ICON_ROWS = Math.ceil(ALL_IDS.length / ICON_COLUMNS);

type Ctx = CanvasRenderingContext2D;

const RIM: Record<ResourceIcon | StatusIcon, string> = {
  wood: '#c08a4f',
  stone: '#a9b0b4',
  clay: '#c8754a',
  water: '#4fb6e0',
  food: '#d8584f',
  grain: '#e6c45a',
  meat: '#d77a6a',
  vegetables: '#ec8f3a',
  fuel: '#f19a3e',
  tools: '#9fb3c2',
  medicine: '#6cc27a',
  clothing: '#b394d6',
  iron: '#8d99a3',
  warning: '#f2c230',
  danger: '#e0483e',
  noWorkers: '#e0483e',
  storageFull: '#f2a03a',
  sleep: '#8fa6e8',
  sick: '#e0483e',
  foodShort: '#e0483e',
  waterShort: '#e0483e',
  growing: '#7cc35a',
};

function badge(ctx: Ctx, rim: string): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1.5;
  ctx.fillStyle = 'rgba(28,32,34,0.9)';
  ctx.beginPath();
  ctx.arc(32, 32, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = rim;
  ctx.beginPath();
  ctx.arc(32, 32, 25, 0, Math.PI * 2);
  ctx.stroke();
}

function poly(ctx: Ctx, points: number[], fill: string, stroke?: string): void {
  ctx.beginPath();
  ctx.moveTo(points[0] ?? 0, points[1] ?? 0);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i] ?? 0, points[i + 1] ?? 0);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function circle(ctx: Ctx, x: number, y: number, r: number, fill: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function log(ctx: Ctx, y: number, x0: number, x1: number): void {
  ctx.fillStyle = '#9a6235';
  ctx.fillRect(x0, y - 5, x1 - x0, 10);
  ctx.fillStyle = '#7a4a26';
  ctx.fillRect(x0, y + 2, x1 - x0, 3);
  circle(ctx, x1, y, 5, '#e2b27a');
  circle(ctx, x1, y, 2, '#b98352');
}

function drop(ctx: Ctx, x: number, y: number, s: number, fill: string): void {
  ctx.beginPath();
  ctx.moveTo(x, y - 14 * s);
  ctx.bezierCurveTo(x + 11 * s, y - 1 * s, x + 9 * s, y + 10 * s, x, y + 10 * s);
  ctx.bezierCurveTo(x - 9 * s, y + 10 * s, x - 11 * s, y - 1 * s, x, y - 14 * s);
  ctx.fillStyle = fill;
  ctx.fill();
  circle(ctx, x - 3 * s, y + 2 * s, 2.2 * s, 'rgba(255,255,255,0.7)');
}

function berries(ctx: Ctx, x: number, y: number, s: number): void {
  poly(ctx, [x - 2, y - 12 * s, x + 9 * s, y - 15 * s, x + 4 * s, y - 7 * s], '#5fae4a');
  for (const [dx, dy] of [
    [-5, 0],
    [5, 1],
    [0, -6],
    [0, 6],
  ] as const) {
    circle(ctx, x + dx * s, y + dy * s, 5.5 * s, '#d8434a');
    circle(ctx, x + dx * s - 1.6 * s, y + dy * s - 1.6 * s, 1.5 * s, '#ffb0b0');
  }
}

function hammer(ctx: Ctx, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.7);
  ctx.scale(s, s);
  ctx.fillStyle = '#b98352';
  ctx.fillRect(-2.5, -6, 5, 24);
  ctx.fillStyle = '#c9d3da';
  ctx.fillRect(-10, -13, 20, 9);
  ctx.fillStyle = '#8c979f';
  ctx.fillRect(-10, -6, 20, 2);
  ctx.restore();
}

function person(ctx: Ctx, x: number, y: number, s: number, fill: string): void {
  circle(ctx, x, y - 8 * s, 5 * s, fill);
  ctx.beginPath();
  ctx.moveTo(x - 9 * s, y + 10 * s);
  ctx.quadraticCurveTo(x - 9 * s, y - 2 * s, x, y - 2 * s);
  ctx.quadraticCurveTo(x + 9 * s, y - 2 * s, x + 9 * s, y + 10 * s);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function alertCorner(ctx: Ctx): void {
  circle(ctx, 47, 17, 9, '#e0483e');
  ctx.fillStyle = '#fff';
  ctx.fillRect(45.6, 11, 2.8, 7.5);
  ctx.fillRect(45.6, 20, 2.8, 2.8);
}

function text(ctx: Ctx, value: string, x: number, y: number, size: number, fill: string): void {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fill;
  ctx.fillText(value, x, y);
}

const GLYPHS: Record<ResourceIcon | StatusIcon, (ctx: Ctx) => void> = {
  wood: (ctx) => {
    log(ctx, 38, 14, 44);
    log(ctx, 26, 18, 48);
  },
  stone: (ctx) => {
    poly(ctx, [14, 42, 18, 30, 29, 26, 36, 34, 33, 44], '#9aa3a8', '#5d666b');
    poly(ctx, [30, 44, 34, 30, 44, 22, 52, 32, 48, 44], '#c2c9cc', '#5d666b');
  },
  clay: (ctx) => {
    poly(ctx, [20, 22, 44, 22, 41, 26, 46, 44, 18, 44, 23, 26], '#c26a42', '#7d3f22');
    ctx.fillStyle = '#e19a72';
    ctx.fillRect(22, 30, 20, 3);
  },
  water: (ctx) => drop(ctx, 32, 33, 1.15, '#4fb6e0'),
  food: (ctx) => berries(ctx, 32, 34, 1.15),
  grain: (ctx) => {
    ctx.strokeStyle = '#d8b44a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(32, 50);
    ctx.lineTo(32, 18);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const y = 20 + i * 7;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(32 + side * 5, y, 3.2, 5.5, side * 0.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ecc95e';
        ctx.fill();
      }
    }
  },
  meat: (ctx) => {
    ctx.save();
    ctx.translate(32, 32);
    ctx.rotate(-0.6);
    ctx.fillStyle = '#f0e6d6';
    ctx.fillRect(-2.5, 4, 5, 14);
    circle(ctx, -3, 18, 3.5, '#f0e6d6');
    circle(ctx, 3, 18, 3.5, '#f0e6d6');
    ctx.beginPath();
    ctx.ellipse(0, -5, 11, 13, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#c2523f';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-3, -8, 4, 5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#de7b62';
    ctx.fill();
    ctx.restore();
  },
  vegetables: (ctx) => {
    poly(ctx, [24, 22, 40, 22, 33, 52], '#ec8636');
    ctx.strokeStyle = '#b65f20';
    ctx.lineWidth = 1.5;
    for (const y of [29, 36, 42]) {
      ctx.beginPath();
      ctx.moveTo(28, y);
      ctx.lineTo(34, y);
      ctx.stroke();
    }
    poly(ctx, [30, 22, 24, 10, 32, 17, 36, 8, 35, 22], '#5fae4a');
  },
  fuel: (ctx) => {
    ctx.beginPath();
    ctx.moveTo(32, 12);
    ctx.bezierCurveTo(44, 24, 46, 34, 42, 42);
    ctx.bezierCurveTo(38, 50, 26, 50, 22, 42);
    ctx.bezierCurveTo(18, 34, 24, 28, 27, 24);
    ctx.bezierCurveTo(28, 30, 31, 31, 32, 12);
    ctx.fillStyle = '#f08a2e';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(32, 41, 5, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd25a';
    ctx.fill();
  },
  tools: (ctx) => hammer(ctx, 33, 32, 1.1),
  medicine: (ctx) => {
    ctx.fillStyle = '#6cc27a';
    ctx.fillRect(27, 16, 10, 32);
    ctx.fillRect(16, 27, 32, 10);
  },
  clothing: (ctx) =>
    poly(
      ctx,
      [
        24, 16, 28, 16, 32, 20, 36, 16, 40, 16, 50, 24, 45, 31, 42, 28, 42, 48, 22, 48, 22, 28, 19,
        31, 14, 24,
      ],
      '#a47fd0',
      '#6c4f91',
    ),
  iron: (ctx) => {
    poly(ctx, [14, 42, 20, 30, 44, 30, 50, 42], '#7f8a93', '#4b545a');
    poly(ctx, [20, 30, 24, 24, 40, 24, 44, 30], '#aab5bd', '#4b545a');
  },
  warning: (ctx) => {
    poly(ctx, [32, 13, 51, 47, 13, 47], '#f2c230');
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(30, 24, 4, 13);
    ctx.fillRect(30, 40, 4, 4);
  },
  danger: (ctx) => {
    circle(ctx, 32, 32, 16, '#e0483e');
    ctx.fillStyle = '#fff';
    ctx.fillRect(30, 21, 4, 14);
    ctx.fillRect(30, 38, 4, 4);
  },
  noWorkers: (ctx) => {
    person(ctx, 32, 34, 1.2, '#d9dde0');
    ctx.strokeStyle = '#e0483e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(17, 47);
    ctx.lineTo(47, 17);
    ctx.stroke();
  },
  storageFull: (ctx) => {
    ctx.fillStyle = '#b07a44';
    ctx.fillRect(17, 26, 30, 22);
    ctx.strokeStyle = '#6e4724';
    ctx.lineWidth = 2;
    ctx.strokeRect(17, 26, 30, 22);
    ctx.beginPath();
    ctx.moveTo(17, 37);
    ctx.lineTo(47, 37);
    ctx.stroke();
    poly(ctx, [32, 10, 42, 22, 22, 22], '#f2a03a');
  },
  sleep: (ctx) => {
    text(ctx, 'Z', 26, 36, 24, '#c6d3fa');
    text(ctx, 'z', 41, 24, 16, '#c6d3fa');
  },
  sick: (ctx) => {
    circle(ctx, 32, 32, 16, '#f4f1ea');
    ctx.fillStyle = '#e0483e';
    ctx.fillRect(28, 21, 8, 22);
    ctx.fillRect(21, 28, 22, 8);
  },
  foodShort: (ctx) => {
    berries(ctx, 29, 36, 1);
    alertCorner(ctx);
  },
  waterShort: (ctx) => {
    drop(ctx, 29, 36, 1, '#4fb6e0');
    alertCorner(ctx);
  },
  growing: (ctx) => {
    ctx.fillStyle = '#7a5532';
    ctx.fillRect(16, 44, 32, 5);
    ctx.strokeStyle = '#6dbb4f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(32, 44);
    ctx.lineTo(32, 24);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(25, 28, 7, 4, -0.5, 0, Math.PI * 2);
    ctx.ellipse(39, 23, 7, 4, 0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#7cc35a';
    ctx.fill();
  },
};

function drawProgress(ctx: Ctx, step: number): void {
  badge(ctx, '#4c5458');
  const fraction = (step + 0.5) / PROGRESS_STEPS;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#f2c230';
  ctx.beginPath();
  ctx.arc(32, 32, 25, -Math.PI / 2, -Math.PI / 2 + fraction * Math.PI * 2);
  ctx.stroke();
  ctx.lineCap = 'butt';
  hammer(ctx, 33, 32, 1);
}

function drawWorkers(ctx: Ctx, k: number, m: number): void {
  badge(ctx, k === 0 ? '#e0483e' : k < m ? '#f2c230' : '#7cc35a');
  person(ctx, 32, 24, 0.75, '#e6e9eb');
  text(ctx, `${k}/${m}`, 32, 43, 17, '#f4f6f7');
}

/** Draws every icon into one canvas, ICON_COLUMNS cells across. */
export function drawIconAtlas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ICON_COLUMNS * ICON_CELL;
  canvas.height = ICON_ROWS * ICON_CELL;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  for (const [id, cell] of ICON_CELLS) {
    ctx.save();
    ctx.translate((cell % ICON_COLUMNS) * ICON_CELL, Math.floor(cell / ICON_COLUMNS) * ICON_CELL);
    const progress = /^progress(\d+)$/.exec(id);
    const workers = /^workers(\d+)of(\d+)$/.exec(id);
    if (progress) drawProgress(ctx, Number(progress[1]));
    else if (workers) drawWorkers(ctx, Number(workers[1]), Number(workers[2]));
    else {
      const key = id as ResourceIcon | StatusIcon;
      badge(ctx, RIM[key]);
      GLYPHS[key](ctx);
    }
    ctx.restore();
  }
  return canvas;
}
