import { AREA, CARRIER } from './world';
import { clamp, forward, wrap, type JetSim } from './sim';

/** Marks drawn over the picture on every frame: sights, targets, the way to go, the stick. */

const AMBER = '#ffb45e';
const RED = '#ff5a48';
const PALE = 'rgba(232,240,248,0.85)';
const FONT = '600 12px ui-sans-serif, system-ui, sans-serif';

/** What the instruments show: one unit of the game is four metres. */
export const kmh = (speed: number) => Math.round(speed * 9);
export const metres = (d: number) => {
  const m = d * 4;
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
};

export type Project = (x: number, y: number, z: number) => { x: number; y: number; front: boolean };

/** Where the thumb went down and where it is now, in CSS pixels. */
export interface Stick {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export interface Marks {
  sim: JetSim;
  project: Project;
  width: number;
  height: number;
  time: number;
  stick: Stick | null;
  /** The mouse, as an offset from the middle of the screen. */
  mouse: { x: number; y: number } | null;
  /** Radius of the circle that the mouse has to reach before it steers; 0 for none. */
  hint: number;
}

export function fitCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(canvas.clientWidth * scale);
  const h = Math.round(canvas.clientHeight * scale);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const c = canvas.getContext('2d');
  c?.setTransform(scale, 0, 0, scale, 0, 0);
  return c;
}

export function drawMarks(c: CanvasRenderingContext2D, m: Marks) {
  const { sim, width: w, height: h, project } = m;
  c.clearRect(0, 0, w, h);
  const p = sim.player;
  const flying = sim.state === 'flying';
  if (!flying && sim.state !== 'launching') {
    return;
  }
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.font = FONT;
  c.textAlign = 'center';
  c.shadowColor = 'rgba(0,0,0,0.8)';
  c.shadowBlur = 4;
  const at = (x: number, y: number, z: number) => {
    const q = project(x, y, z);
    return { x: q.x * w, y: q.y * h, front: q.front };
  };

  // Sights: where the gun points.
  const [fx, fy, fz] = forward(p);
  const s = at(p.x + fx * 420, p.y + fy * 420, p.z + fz * 420);
  if (s.front) {
    const hot = sim.firing;
    c.strokeStyle = hot ? AMBER : PALE;
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(s.x, s.y, 17, 0, Math.PI * 2);
    for (const [ax, ay] of [
      [-1, 0],
      [1, 0],
      [0, 1],
    ] as const) {
      c.moveTo(s.x + ax * 17, s.y + ay * 17);
      c.lineTo(s.x + ax * 26, s.y + ay * 26);
    }
    c.stroke();
    c.fillStyle = hot ? AMBER : PALE;
    c.beginPath();
    c.arc(s.x, s.y, 1.8, 0, Math.PI * 2);
    c.fill();
    if (m.mouse) {
      c.globalAlpha = 0.35;
      c.beginPath();
      c.moveTo(s.x, s.y);
      c.lineTo(w / 2 + m.mouse.x, h / 2 + m.mouse.y);
      c.stroke();
      c.globalAlpha = 1;
    }
  }

  // Everything that is off the screen gets an arrow on a ring around the middle.
  const edge = (x: number, y: number, z: number, color: string, label: string, big = false) => {
    const dx = x - p.x;
    const dy = y - p.y;
    const dz = z - p.z;
    const right = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
    const ahead = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
    const flat = Math.hypot(right, ahead);
    const side = Math.atan2(right, ahead);
    const up = Math.atan2(dy, flat) - p.pitch;
    const a = Math.atan2(-clamp(up, -1, 1) * 0.8, side);
    const rx = Math.min(w * (w > h ? 0.34 : 0.4), h * 0.8);
    const ry = Math.min(h * 0.31, w * 0.62);
    const ax = w / 2 + Math.cos(a) * rx;
    const ay = h / 2 + Math.sin(a) * ry;
    const k = big ? 11 : 8;
    c.save();
    c.translate(ax, ay);
    c.rotate(a);
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(k, 0);
    c.lineTo(-k * 0.7, -k * 0.75);
    c.lineTo(-k * 0.3, 0);
    c.lineTo(-k * 0.7, k * 0.75);
    c.fill();
    c.restore();
    if (label) c.fillText(label, ax - Math.cos(a) * 30, ay - Math.sin(a) * 20 + 4);
  };
  const inside = (q: { x: number; y: number; front: boolean }, pad = 14) =>
    q.front && q.x > pad && q.x < w - pad && q.y > pad && q.y < h - pad;

  // Enemies.
  if (flying) {
    const list = sim.alive
      .map((f) => ({ f, d: Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z) }))
      .sort((a, b) => a.d - b.d);
    let arrows = 0;
    for (const { f, d } of list) {
      const mid = f.def.surface ? 5 : 0;
      const q = at(f.x, f.y + mid, f.z);
      const locked = f === sim.target;
      if (!inside(q)) {
        if (arrows++ < 4 || locked) edge(f.x, f.y, f.z, RED, arrows === 1 ? metres(d) : '');
        continue;
      }
      const r = clamp((f.def.radius * h * 0.95) / Math.max(30, d), 11, 54);
      c.strokeStyle = locked && sim.lock >= 1 ? RED : locked ? AMBER : 'rgba(255,110,92,0.8)';
      c.lineWidth = locked ? 2.2 : 1.4;
      const k = r * 0.45;
      c.beginPath();
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        c.moveTo(q.x + sx * r, q.y + sy * (r - k));
        c.lineTo(q.x + sx * r, q.y + sy * r);
        c.lineTo(q.x + sx * (r - k), q.y + sy * r);
      }
      c.stroke();
      c.fillStyle = locked ? '#ffd9b0' : 'rgba(255,190,180,0.85)';
      c.fillText(metres(d), q.x, q.y + r + 15);
      if (f.hp < f.maxHp) {
        const bw = Math.max(30, r * 1.7);
        c.fillStyle = 'rgba(0,0,0,0.5)';
        c.fillRect(q.x - bw / 2, q.y - r - 10, bw, 4);
        c.fillStyle = RED;
        c.fillRect(q.x - bw / 2, q.y - r - 10, bw * Math.max(0, f.hp / f.maxHp), 4);
      }
      if (!locked) continue;
      // The missile's seeker closes in on its target.
      if (sim.lock < 1) {
        c.beginPath();
        c.arc(q.x, q.y, r + 9, -Math.PI / 2, -Math.PI / 2 + sim.lock * Math.PI * 2);
        c.stroke();
      } else {
        const j = r + 9 + Math.sin(m.time * 9) * 1.5;
        c.beginPath();
        c.moveTo(q.x, q.y - j);
        c.lineTo(q.x + j, q.y);
        c.lineTo(q.x, q.y + j);
        c.lineTo(q.x - j, q.y);
        c.closePath();
        c.stroke();
        c.fillStyle = RED;
        c.fillText('LOCK', q.x, q.y - j - 6);
      }
    }
    // Aim here: ahead of something that moves.
    const aim = sim.aim;
    if (aim && aim.dist < 560) {
      const q = at(aim.x, aim.y, aim.z);
      if (inside(q)) {
        const good = aim.dist < 470 && aim.angle < 0.12;
        c.strokeStyle = good ? '#8dffb0' : AMBER;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(q.x, q.y, 9, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = c.strokeStyle;
        c.beginPath();
        c.arc(q.x, q.y, 2.2, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  // The next place to fly to.
  const g = sim.guide();
  if (g) {
    const q = at(g.x, g.y, g.z);
    const d = Math.hypot(g.x - p.x, g.y - p.y, g.z - p.z);
    if (inside(q, 30)) {
      const r = 12 + Math.sin(m.time * 4) * 1.5;
      c.strokeStyle = AMBER;
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(q.x, q.y - r);
      c.lineTo(q.x + r, q.y);
      c.lineTo(q.x, q.y + r);
      c.lineTo(q.x - r, q.y);
      c.closePath();
      c.stroke();
      c.fillStyle = '#ffe0b8';
      c.fillText(metres(d), q.x, q.y + r + 16);
    } else edge(g.x, g.y, g.z, AMBER, metres(d), true);
  }

  // An enemy missile on its way.
  const threat = sim.threat();
  if (threat && flying) {
    const { missile: t, dist } = threat;
    const blink = Math.sin(m.time * (dist < 200 ? 26 : 14)) > -0.3;
    const q = at(t.x, t.y, t.z);
    if (blink && inside(q)) {
      c.strokeStyle = '#ffe14d';
      c.lineWidth = 2;
      c.strokeRect(q.x - 9, q.y - 9, 18, 18);
    } else if (blink) edge(t.x, t.y, t.z, '#ffe14d', metres(dist), true);
  }

  // Speed and height beside the sights, on screens with room for them.
  if (w >= 560) {
    const gap = Math.min(190, w * 0.17);
    c.fillStyle = PALE;
    c.font = '700 15px ui-sans-serif, system-ui, sans-serif';
    c.textAlign = 'right';
    c.fillText(`${kmh(p.speed)}`, w / 2 - gap, h / 2 + 5);
    c.textAlign = 'left';
    c.fillText(`${Math.round((p.y * 4) / 10) * 10}`, w / 2 + gap, h / 2 + 5);
    c.font = '600 10px ui-sans-serif, system-ui, sans-serif';
    c.fillStyle = 'rgba(232,240,248,0.85)';
    c.fillText('HEIGHT m', w / 2 + gap, h / 2 - 11);
    c.textAlign = 'right';
    c.fillText('SPEED km/h', w / 2 - gap, h / 2 - 11);
  }

  if (m.hint > 0 && flying) {
    c.setLineDash([7, 8]);
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(w / 2, h / 2, m.hint, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    c.font = '700 14px ui-sans-serif, system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillStyle = '#ffffff';
    c.fillText('Move the mouse here to steer', w / 2, h / 2 + m.hint + 22);
  }

  // The thumb stick.
  if (m.stick) {
    const { x, y, dx, dy } = m.stick;
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(255,255,255,0.3)';
    c.fillStyle = 'rgba(10,16,26,0.28)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(x, y, 56, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.55)';
    c.beginPath();
    c.arc(x + dx, y + dy, 24, 0, Math.PI * 2);
    c.fill();
  }
  c.shadowBlur = 0;
}

const RANGE = 950;

/** A small map with the jet in the middle, pointing up. */
export function drawRadar(c: CanvasRenderingContext2D, size: number, sim: JetSim, time: number) {
  const p = sim.player;
  const r = size / 2;
  c.clearRect(0, 0, size, size);
  c.save();
  c.translate(r, r);
  c.beginPath();
  c.arc(0, 0, r - 1, 0, Math.PI * 2);
  c.fillStyle = 'rgba(8,14,24,0.62)';
  c.fill();
  c.strokeStyle = 'rgba(200,215,230,0.35)';
  c.lineWidth = 1.2;
  c.stroke();
  c.clip();
  c.strokeStyle = 'rgba(200,215,230,0.13)';
  c.beginPath();
  c.arc(0, 0, r * 0.5, 0, Math.PI * 2);
  c.moveTo(-r, 0);
  c.lineTo(r, 0);
  c.moveTo(0, -r);
  c.lineTo(0, r);
  c.stroke();
  // The missile's field of view.
  c.fillStyle = 'rgba(255,255,255,0.06)';
  c.beginPath();
  c.moveTo(0, 0);
  c.arc(0, 0, r, -Math.PI / 2 - 0.44, -Math.PI / 2 + 0.44);
  c.fill();

  const spot = (x: number, z: number, keep: boolean) => {
    const dx = x - p.x;
    const dz = z - p.z;
    const a = wrap(Math.atan2(dx, dz) - p.yaw);
    const d = Math.hypot(dx, dz);
    if (d > RANGE && !keep) return null;
    const k = Math.min(0.9, d / RANGE) * (r - 2);
    return { x: Math.sin(a) * k, y: -Math.cos(a) * k };
  };
  const dot = (
    q: { x: number; y: number } | null,
    color: string,
    size_: number,
    square = false,
  ) => {
    if (!q) return;
    c.fillStyle = color;
    c.beginPath();
    if (square) c.rect(q.x - size_, q.y - size_, size_ * 2, size_ * 2);
    else c.arc(q.x, q.y, size_, 0, Math.PI * 2);
    c.fill();
  };
  dot(spot(0, 0, true), '#dfe7ee', 2.6, true);
  const g = sim.guide();
  if (g) dot(spot(g.x, g.z, true), AMBER, 3.2);
  for (const f of sim.alive)
    dot(spot(f.x, f.z, true), RED, f === sim.target ? 3.6 : 2.6, f.def.surface);
  for (const m of sim.missiles)
    if (!m.mine && !m.lost && Math.sin(time * 18) > -0.4) dot(spot(m.x, m.z, false), '#ffe14d', 2);
  // The edge of the area.
  const out = Math.hypot(p.x - AREA.x, p.z - AREA.z);
  if (out > AREA.r - RANGE) {
    const a = wrap(Math.atan2(AREA.x - p.x, AREA.z - p.z) - p.yaw);
    c.strokeStyle = 'rgba(255,180,94,0.5)';
    c.beginPath();
    c.arc(
      Math.sin(a) * ((out / RANGE) * r),
      -Math.cos(a) * ((out / RANGE) * r),
      (AREA.r / RANGE) * r,
      0,
      Math.PI * 2,
    );
    c.stroke();
  }
  // The jet itself.
  c.fillStyle = '#ffffff';
  c.beginPath();
  c.moveTo(0, -5.5);
  c.lineTo(4, 4.5);
  c.lineTo(0, 2.4);
  c.lineTo(-4, 4.5);
  c.fill();
  c.restore();
}

/** Height above the deck, for the landing. */
export const aboveDeck = (sim: JetSim) => sim.player.y - CARRIER.deckY;
