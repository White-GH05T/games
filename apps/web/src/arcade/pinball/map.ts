import { AMBER, LIME, SKY } from './art';
import type { TableView } from './online';
import {
  ARCH,
  BUMPER_R,
  BUMPERS,
  CHARGES,
  DROPS,
  EYE,
  FLIPPER,
  HEIGHT,
  LANE_WALLS,
  LANE_X,
  LEFT,
  PIVOTS,
  RAILS,
  RIGHT,
  SLINGS,
  WIDTH,
} from './table';

/** A small drawing of the friend's table, with their ball moving on it. */
export class TableMap {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly plan: HTMLCanvasElement;
  private balls: { x: number; y: number }[] = [];
  private drawn = '';

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.plan = document.createElement('canvas');
    this.plan.width = canvas.width;
    this.plan.height = canvas.height;
    paintPlan(this.plan);
  }

  draw(view: TableView | null, dt: number) {
    const to = view?.balls ?? [];
    // The balls glide between the places they were last seen in.
    this.balls = to.map((b, i) => {
      const from = this.balls[i];
      if (!from || Math.hypot(from.x - b.x, from.y - b.y) > 420) return { ...b };
      const k = Math.min(1, dt * 11);
      return { x: from.x + (b.x - from.x) * k, y: from.y + (b.y - from.y) * k };
    });
    const flips = view?.flippers ?? [false, false];
    const key = `${this.balls.map((b) => `${b.x.toFixed(0)},${b.y.toFixed(0)}`).join()}|${flips.join()}`;
    if (key === this.drawn) return;
    this.drawn = key;

    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(this.plan, 0, 0);
    ctx.scale(canvas.width / WIDTH, canvas.height / HEIGHT);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 18;
    PIVOTS.forEach((p, side) => {
      const a = flips[side] ? -FLIPPER.up : FLIPPER.rest;
      const dir = side === 0 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(a) * FLIPPER.length * dir, p.y + Math.sin(a) * FLIPPER.length);
      ctx.stroke();
    });
    for (const b of this.balls) {
      ctx.fillStyle = 'rgba(200,244,60,0.35)';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 21, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function paintPlan(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  ctx.scale(canvas.width / WIDTH, canvas.height / HEIGHT);
  ctx.beginPath();
  ctx.moveTo(LEFT, HEIGHT);
  ctx.lineTo(LEFT, ARCH.y);
  ctx.arc(ARCH.x, ARCH.y, ARCH.r, Math.PI, 0);
  ctx.lineTo(RIGHT, HEIGHT);
  ctx.closePath();
  ctx.fillStyle = '#16235c';
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#8fb1ff';
  ctx.stroke();
  ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#8fb1ff';
  const lines = [
    ...RAILS.slice(2),
    ...LANE_WALLS.map((l) => [
      { x: l.x, y: l.y0 },
      { x: l.x, y: l.y1 },
    ]),
  ];
  for (const rail of lines) {
    ctx.beginPath();
    rail.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  }
  ctx.fillStyle = '#7f74ff';
  for (const b of BUMPERS) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, BUMPER_R, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const s of SLINGS) {
    ctx.beginPath();
    ctx.moveTo(s.a.x, s.a.y);
    ctx.lineTo(s.b.x, s.b.y);
    ctx.lineTo(s.c.x, s.c.y);
    ctx.fill();
  }
  ctx.fillStyle = '#04060f';
  ctx.strokeStyle = LIME;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(EYE.x, EYE.y, EYE.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 10;
  ctx.strokeStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(DROPS[0]!.a.x, DROPS[0]!.a.y);
  ctx.lineTo(DROPS.at(-1)!.b.x, DROPS.at(-1)!.b.y);
  ctx.stroke();
  ctx.strokeStyle = SKY;
  ctx.beginPath();
  ctx.moveTo(CHARGES[0]!.a.x, CHARGES[0]!.a.y);
  ctx.lineTo(CHARGES.at(-1)!.b.x, CHARGES.at(-1)!.b.y);
  ctx.stroke();
  ctx.fillStyle = 'rgba(4,6,18,0.4)';
  ctx.fillRect(LANE_X, 300, RIGHT - LANE_X, HEIGHT - 300);
}
