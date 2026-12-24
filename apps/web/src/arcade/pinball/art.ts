import {
  BUMPER_R,
  BUMPERS,
  CHARGES,
  DROPS,
  EYE,
  HEIGHT,
  LANE_WALLS,
  LANE_X,
  LANES,
  RAILS,
  SLINGS,
  WIDTH,
  type Point,
} from './table';

/** Everything painted: the playfield, its lights and the reflections in the chrome. */

export const LIME = '#c8f43c';
export const AMBER = '#ffb02e';
export const SKY = '#6fd3ff';
const FONT = "'Outfit Variable', 'Arial Black', system-ui, sans-serif";

type Ctx = CanvasRenderingContext2D;

export interface Lamp {
  id: string;
  x: number;
  y: number;
  /** Size on the table, including the glow around it. */
  w: number;
  h: number;
  paint: (ctx: Ctx, lit: boolean) => void;
}

function disc(letter: string, r: number, color: string) {
  return (ctx: Ctx, lit: boolean) => {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = lit ? color : 'rgba(6,10,28,0.72)';
    ctx.fill();
    ctx.lineWidth = r * 0.14;
    ctx.strokeStyle = lit ? '#ffffff' : `${color}99`;
    ctx.stroke();
    ctx.fillStyle = lit ? '#10160a' : `${color}b0`;
    ctx.font = `900 ${r * (letter.length > 1 ? 1.05 : 1.35)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, 0, r * 0.08);
  };
}

function arrow(size: number, color: string, angle = 0) {
  return (ctx: Ctx, lit: boolean) => {
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.72, size * 0.25);
    ctx.lineTo(size * 0.3, size * 0.25);
    ctx.lineTo(size * 0.3, size);
    ctx.lineTo(-size * 0.3, size);
    ctx.lineTo(-size * 0.3, size * 0.25);
    ctx.lineTo(-size * 0.72, size * 0.25);
    ctx.closePath();
    ctx.fillStyle = lit ? color : 'rgba(6,10,28,0.72)';
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = lit ? '#ffffff' : `${color}99`;
    ctx.stroke();
  };
}

function pill(text: string, w: number, h: number, color: string) {
  return (ctx: Ctx, lit: boolean) => {
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
    ctx.fillStyle = lit ? color : 'rgba(6,10,28,0.72)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = lit ? '#ffffff' : `${color}80`;
    ctx.stroke();
    ctx.fillStyle = lit ? '#10160a' : `${color}a0`;
    ctx.font = `800 ${h * 0.62}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, h * 0.06);
  };
}

/** Lights under the playfield. The scene brightens them as the game goes. */
export const LAMPS: readonly Lamp[] = [
  ...LANES.map((l, i) => ({
    id: `lane${i}`,
    x: l.x,
    y: 163,
    w: 40,
    h: 40,
    paint: disc(l.letter, 13, LIME),
  })),
  ...DROPS.map((d, i) => ({
    id: `drop${i}`,
    x: d.a.x + 38,
    y: (d.a.y + d.b.y) / 2,
    w: 32,
    h: 32,
    paint: disc(d.letter, 10, AMBER),
  })),
  ...CHARGES.map((c, i) => ({
    id: `charge${i}`,
    x: c.a.x - 40,
    y: (c.a.y + c.b.y) / 2,
    w: 44,
    h: 44,
    paint: arrow(13, SKY, Math.PI / 2),
  })),
  { id: 'orbit0', x: 35, y: 424, w: 56, h: 56, paint: arrow(18, LIME) },
  { id: 'orbit1', x: 429, y: 424, w: 56, h: 56, paint: arrow(18, LIME) },
  { id: 'eye', x: EYE.x, y: 494, w: 72, h: 72, paint: arrow(24, LIME) },
  ...[2, 3, 4, 5, 6].map((n, i) => {
    const a = ((i - 2) * 24 * Math.PI) / 180;
    return {
      id: `x${n}`,
      x: 232 + Math.sin(a) * 118,
      y: 762 - Math.cos(a) * 104,
      w: 50,
      h: 50,
      paint: disc(`${n}x`, 16, LIME),
    };
  }),
  { id: 'saver', x: 232, y: 846, w: 110, h: 34, paint: pill('BALL SAVER', 88, 19, SKY) },
];

function line(ctx: Ctx, points: readonly Point[]) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
}

/** A jagged bolt from `a` to `b`. */
function bolt(ctx: Ctx, a: Point, b: Point, width: number, random: () => number) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const nx = -dy / len;
  const ny = dx / len;
  const n = 9;
  const mid: { p: Point; w: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const off = i === 0 || i === n ? 0 : (random() - 0.5) * len * 0.13;
    mid.push({
      p: { x: a.x + dx * t + nx * off, y: a.y + dy * t + ny * off },
      w: width * (1 - t * 0.85),
    });
  }
  ctx.beginPath();
  mid.forEach(({ p, w }, i) =>
    i ? ctx.lineTo(p.x + nx * w, p.y + ny * w) : ctx.moveTo(p.x + nx * w, p.y + ny * w),
  );
  for (const { p, w } of mid.reverse()) ctx.lineTo(p.x - nx * w, p.y - ny * w);
  ctx.closePath();
}

/** Paints the whole playfield, with the lights off and soft shadows under what stands on it. */
export function paintPlayfield(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const base = ctx.createRadialGradient(EYE.x, EYE.y, 20, EYE.x, EYE.y, 640);
  base.addColorStop(0, '#3a59b4');
  base.addColorStop(0.25, '#253c8c');
  base.addColorStop(0.6, '#16235c');
  base.addColorStop(1, '#0a1030');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Clouds turning around the eye of the storm.
  ctx.lineCap = 'round';
  const clouds = ['#5b4fd0', '#2f7fae', '#3f63cc', '#7a5fe0', '#246a94'];
  for (let k = 0; k < 15; k++) {
    const start = (k / 15) * Math.PI * 2 + random() * 0.3;
    const spin = 1.6 + random() * 0.5;
    for (const [w, alpha] of [
      [46, 0.05],
      [30, 0.06],
      [16, 0.08],
      [5, 0.12],
    ] as const) {
      ctx.strokeStyle = clouds[k % clouds.length]!;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let t = 0; t <= 1; t += 0.02) {
        const r = 34 * Math.exp(t * 2.95);
        const a = start + t * spin * 1.7;
        ctx.lineWidth = w * (0.35 + t * 1.3);
        const x = EYE.x + Math.cos(a) * r;
        const y = EYE.y + Math.sin(a) * r;
        if (t === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  // Rain.
  ctx.globalAlpha = 0.1;
  ctx.strokeStyle = '#bfe4ff';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 240; i++) {
    const x = random() * WIDTH;
    const y = random() * HEIGHT;
    const l = 10 + random() * 24;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - l * 0.25, y + l);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Lightning from the eye to the flippers.
  for (const [to, w] of [
    [{ x: 96, y: 660 }, 7],
    [{ x: 372, y: 664 }, 7],
  ] as const) {
    const from = { x: EYE.x + (to.x < EYE.x ? -26 : 26), y: EYE.y + 40 };
    const s = seed;
    ctx.save();
    ctx.shadowColor = LIME;
    ctx.shadowBlur = 50;
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = LIME;
    bolt(ctx, from, to, w, random);
    ctx.fill();
    ctx.restore();
    seed = s;
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#f4ffd0';
    bolt(ctx, from, to, w * 0.45, random);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // The name, between the slingshots.
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 47px ${FONT}`;
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = 14;
  const ink = ctx.createLinearGradient(0, 578, 0, 622);
  ink.addColorStop(0, '#ffffff');
  ink.addColorStop(0.5, '#e9ff9a');
  ink.addColorStop(1, LIME);
  ctx.fillStyle = ink;
  ctx.fillText('THUNDER', 232, 602, 230);
  ctx.restore();

  // Coloured beds under the orbits, lanes and slingshots.
  const bed = (points: Point[], color: string) => {
    ctx.fillStyle = color;
    line(ctx, points);
    ctx.closePath();
    ctx.fill();
  };
  bed(
    [
      { x: 14, y: 250 },
      { x: 56, y: 250 },
      { x: 56, y: 452 },
      { x: 14, y: 452 },
    ],
    'rgba(200,244,60,0.10)',
  );
  bed(
    [
      { x: 408, y: 250 },
      { x: 450, y: 250 },
      { x: 450, y: 452 },
      { x: 408, y: 452 },
    ],
    'rgba(200,244,60,0.10)',
  );
  ctx.fillStyle = 'rgba(4,6,18,0.62)';
  ctx.fillRect(LANE_X, 250, WIDTH - LANE_X, 750);
  // Chevrons up the plunger lane.
  ctx.strokeStyle = 'rgba(200,244,60,0.4)';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'miter';
  for (let y = 360; y < 880; y += 74) {
    ctx.beginPath();
    ctx.moveTo(460, y + 12);
    ctx.lineTo(470, y);
    ctx.lineTo(480, y + 12);
    ctx.stroke();
  }

  // Labels.
  ctx.fillStyle = 'rgba(214,232,255,0.72)';
  ctx.font = `800 11px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('MULTIBALL', EYE.x, 530);
  ctx.save();
  ctx.translate(424 - 46, 562);
  ctx.rotate(Math.PI / 2);
  ctx.fillText('CHARGE', 0, 0);
  ctx.restore();

  // Shadows, falling down and to the right.
  ctx.save();
  ctx.translate(5, 8);
  ctx.strokeStyle = 'rgba(2,4,14,0.4)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const w of [14, 9]) {
    ctx.lineWidth = w;
    for (const rail of RAILS) {
      line(ctx, rail);
      ctx.stroke();
    }
    for (const l of LANE_WALLS) {
      line(ctx, [
        { x: l.x, y: l.y0 },
        { x: l.x, y: l.y1 },
      ]);
      ctx.stroke();
    }
    for (const d of [...DROPS, ...CHARGES]) {
      line(ctx, [d.a, d.b]);
      ctx.stroke();
    }
  }
  for (const b of BUMPERS) {
    const g = ctx.createRadialGradient(b.x, b.y, BUMPER_R * 0.6, b.x, b.y, BUMPER_R * 1.7);
    g.addColorStop(0, 'rgba(2,4,14,0.85)');
    g.addColorStop(1, 'rgba(2,4,14,0)');
    ctx.fillStyle = g;
    ctx.fillRect(b.x - 60, b.y - 60, 120, 120);
  }
  ctx.fillStyle = 'rgba(2,4,14,0.45)';
  for (const s of SLINGS) {
    line(ctx, [s.a, s.b, s.c]);
    ctx.closePath();
    ctx.lineWidth = 10;
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // The eye itself.
  const hole = ctx.createRadialGradient(EYE.x, EYE.y, 3, EYE.x, EYE.y, EYE.r + 7);
  hole.addColorStop(0, '#000000');
  hole.addColorStop(0.72, '#04060f');
  hole.addColorStop(0.8, '#8fb1ff');
  hole.addColorStop(1, 'rgba(143,177,255,0)');
  ctx.fillStyle = hole;
  ctx.beginPath();
  ctx.arc(EYE.x, EYE.y, EYE.r + 7, 0, Math.PI * 2);
  ctx.fill();

  for (const lamp of LAMPS) {
    ctx.save();
    ctx.translate(lamp.x, lamp.y);
    lamp.paint(ctx, false);
    ctx.restore();
  }
}

export const ATLAS = { size: 1024, cols: 6, cell: 170 };

/** All the lit lights on one sheet, each with a glow around it. */
export function paintLamps(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  LAMPS.forEach((lamp, i) => {
    const { cell, cols } = ATLAS;
    ctx.save();
    ctx.translate(((i % cols) + 0.5) * cell, (Math.floor(i / cols) + 0.5) * cell);
    ctx.scale(cell / lamp.w, cell / lamp.h);
    ctx.save();
    ctx.shadowColor = '#e9ff9a';
    ctx.shadowBlur = 26;
    lamp.paint(ctx, true);
    ctx.restore();
    lamp.paint(ctx, true);
    ctx.restore();
  });
}

/** What the chrome reflects: a bright ceiling, a dark room and the blue table below. */
export function paintChrome(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const n = canvas.width;
  const g = ctx.createLinearGradient(0, 0, 0, n);
  g.addColorStop(0, '#f5f9ff');
  g.addColorStop(0.26, '#c4d2ef');
  g.addColorStop(0.44, '#6f7fae');
  g.addColorStop(0.52, '#161b36');
  g.addColorStop(0.66, '#243a86');
  g.addColorStop(0.86, '#6d8be0');
  g.addColorStop(1, '#dfe9ff');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, n, n);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.ellipse(n * 0.36, n * 0.27, n * 0.13, n * 0.07, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(200,244,60,0.35)';
  ctx.beginPath();
  ctx.ellipse(n * 0.62, n * 0.78, n * 0.2, n * 0.06, 0.2, 0, Math.PI * 2);
  ctx.fill();
}

/** The top of a bumper: a bolt in a ring. */
export function paintCap(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const n = canvas.width;
  ctx.setTransform(n / 100, 0, 0, n / 100, 0, 0);
  const g = ctx.createRadialGradient(50, 42, 6, 50, 50, 50);
  g.addColorStop(0, '#7f74ff');
  g.addColorStop(0.7, '#3a2fae');
  g.addColorStop(1, '#1d1666');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 100, 100);
  ctx.strokeStyle = LIME;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(50, 50, 40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f2ffc4';
  ctx.beginPath();
  ctx.moveTo(57, 17);
  ctx.lineTo(31, 55);
  ctx.lineTo(47, 55);
  ctx.lineTo(41, 83);
  ctx.lineTo(69, 43);
  ctx.lineTo(52, 43);
  ctx.closePath();
  ctx.fill();
}

/** The plate below the flippers. */
export function paintApron(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#2a3a86');
  g.addColorStop(1, '#0c1233');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = LIME;
  ctx.fillRect(0, 0, w, h * 0.05);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${h * 0.46}px ${FONT}`;
  ctx.fillStyle = '#eef6ff';
  ctx.fillText('THUNDER PINBALL', w / 2, h * 0.56, w * 0.86);
}
