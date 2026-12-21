/**
 * Draws Sticky Fight on a 2D canvas. Built for big crowds: enemies of one kind are drawn as
 * a single batched path, glows are pre-rendered sprites, and anything off screen is skipped.
 */

import { ENEMIES, ENEMY_KINDS, WEAPONS, type EnemyKind } from './content';
import type { World } from './world';
import { MAX_ENEMIES, type Enemy } from './world';

export type Quality = 'high' | 'low';

const GEM_COLORS = ['#5fd3ff', '#7dffb2', '#ff6bd6', '#ffd84d'];
const TILE = 360;
const DECO_CELL = 420;

export class StickyRenderer {
  quality: Quality = 'high';
  private w = 1;
  private h = 1;
  private dpr = 1;
  private readonly glows = new Map<string, HTMLCanvasElement>();
  private ground: CanvasPattern | null = null;
  private vignette: HTMLCanvasElement | null = null;
  private decos: HTMLCanvasElement[] = [];
  private readonly groups = new Map<string, Int32Array>();
  private readonly groupN = new Map<string, number>();

  constructor(private readonly ctx: CanvasRenderingContext2D) {
    for (const kind of ENEMY_KINDS) {
      for (const key of [kind, `${kind}!`]) {
        this.groups.set(key, new Int32Array(MAX_ENEMIES));
        this.groupN.set(key, 0);
      }
    }
    this.groups.set('flash', new Int32Array(MAX_ENEMIES));
    this.groupN.set('flash', 0);
  }

  resize(w: number, h: number, dpr: number) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.vignette = null;
  }

  /** Draws the whole scene with the camera centred on (camX, camY). */
  draw(world: World, camX: number, camY: number, zoom: number, time: number) {
    const { ctx } = this;
    const hi = this.quality === 'high';
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#1a0f3d';
    ctx.fillRect(0, 0, this.w, this.h);

    const halfW = this.w / 2 / zoom;
    const halfH = this.h / 2 / zoom;
    const left = camX - halfW;
    const top = camY - halfH;
    const right = camX + halfW;
    const bottom = camY + halfH;

    ctx.save();
    ctx.translate(this.w / 2, this.h / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    this.drawGround(left, top, right, bottom);
    this.drawDecorations(left, top, right, bottom, time);
    this.drawAuraAndVortices(world, time);
    this.drawDrops(world, left, top, right, bottom, time);
    this.drawChests(world, time);
    this.drawShadows(world, left - 60, top - 60, right + 60, bottom + 120);
    this.drawEnemies(world, left - 60, top - 20, right + 60, bottom + 140, hi);
    this.drawPlayer(world, time);
    this.drawOrbs(world, hi);
    this.drawProjectiles(world, left - 40, top - 40, right + 40, bottom + 40, hi);
    this.drawFx(world, hi);
    this.drawParticles(world, left, top, right, bottom, hi);
    this.drawTexts(world, hi);
    ctx.restore();

    this.drawIndicators(world, camX, camY, zoom);
    this.drawVignette(world);
  }

  // ── Background ─────────────────────────────────────────────────────────────

  private drawGround(left: number, top: number, right: number, bottom: number) {
    const { ctx } = this;
    if (!this.ground) {
      const tile = paintGroundTile();
      const pattern = ctx.createPattern(tile, 'repeat');
      if (pattern && typeof DOMMatrix !== 'undefined')
        pattern.setTransform(new DOMMatrix().scale(0.5));
      this.ground = pattern;
    }
    if (!this.ground) return;
    ctx.fillStyle = this.ground;
    ctx.fillRect(left - 2, top - 2, right - left + 4, bottom - top + 4);
  }

  private drawDecorations(left: number, top: number, right: number, bottom: number, time: number) {
    if (this.decos.length === 0) this.decos = paintDecorations();
    const { ctx } = this;
    const c0 = Math.floor((left - 120) / DECO_CELL);
    const c1 = Math.floor((right + 120) / DECO_CELL);
    const r0 = Math.floor((top - 160) / DECO_CELL);
    const r1 = Math.floor((bottom + 60) / DECO_CELL);
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        const h = hash2(cx, cy);
        if ((h & 7) > 4) continue;
        const sprite = this.decos[(h >>> 3) % this.decos.length]!;
        const x = cx * DECO_CELL + ((h >>> 8) % 300) + 60;
        const y = cy * DECO_CELL + ((h >>> 16) % 300) + 60;
        const bob = Math.sin(time * 1.5 + (h & 255)) * 1.5;
        const sw = sprite.width / 2;
        const sh = sprite.height / 2;
        ctx.drawImage(sprite, x - sw / 2, y - sh + bob, sw, sh);
      }
    }
  }

  private drawVignette(world: World) {
    const { ctx } = this;
    if (!this.vignette) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(128, 128, 60, 128, 128, 182);
      grad.addColorStop(0, 'rgba(10,0,30,0)');
      grad.addColorStop(1, 'rgba(10,0,30,0.55)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
      this.vignette = c;
    }
    ctx.drawImage(this.vignette, 0, 0, this.w, this.h);
    const hpPct = world.player.hp / world.stats.maxHp;
    if (hpPct < 0.3 || world.player.flash > 0) {
      const a = Math.max(hpPct < 0.3 ? (0.3 - hpPct) * 1.4 : 0, world.player.flash * 1.2);
      const g = ctx.createRadialGradient(
        this.w / 2,
        this.h / 2,
        Math.min(this.w, this.h) * 0.3,
        this.w / 2,
        this.h / 2,
        Math.max(this.w, this.h) * 0.7,
      );
      g.addColorStop(0, 'rgba(255,0,60,0)');
      g.addColorStop(1, `rgba(255,0,60,${Math.min(0.55, a)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.w, this.h);
    }
  }

  // ── Characters ─────────────────────────────────────────────────────────────

  private drawShadows(world: World, l: number, t: number, r: number, b: number) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(8,0,25,0.32)';
    ctx.beginPath();
    for (let i = 0; i < world.enemyCount; i++) {
      const e = world.enemies[i]!;
      if (e.x < l || e.x > r || e.y < t || e.y > b) continue;
      const rx = 9 * e.scale;
      ctx.moveTo(e.x + rx, e.y);
      ctx.ellipse(e.x, e.y, rx, rx * 0.4, 0, 0, Math.PI * 2);
    }
    const p = world.player;
    ctx.moveTo(p.x + 11, p.y);
    ctx.ellipse(p.x, p.y, 11, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawEnemies(world: World, l: number, t: number, r: number, b: number, hi: boolean) {
    const { ctx } = this;
    for (const key of this.groupN.keys()) this.groupN.set(key, 0);
    let boss: Enemy | null = null;
    for (let i = 0; i < world.enemyCount; i++) {
      const e = world.enemies[i]!;
      if (e.x < l || e.x > r || e.y < t || e.y > b) continue;
      if (e.kind === 'boss') {
        boss = e;
        continue;
      }
      const key = e.flash > 0.06 ? 'flash' : e.elite ? `${e.kind}!` : e.kind;
      const n = this.groupN.get(key)!;
      this.groups.get(key)![n] = i;
      this.groupN.set(key, n + 1);
    }
    const px = world.player.x;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Elites first get a golden halo.
    for (const kind of ENEMY_KINDS) {
      const n = this.groupN.get(`${kind}!`)!;
      if (n === 0) continue;
      const idx = this.groups.get(`${kind}!`)!;
      const halo = this.glow('#ffd84d');
      for (let k = 0; k < n; k++) {
        const e = world.enemies[idx[k]!]!;
        const s = 46 * e.scale;
        ctx.drawImage(halo, e.x - s, e.y - 20 * e.scale - s, s * 2, s * 2);
      }
    }

    for (const kind of ENEMY_KINDS) {
      for (const elite of [false, true]) {
        const key = elite ? `${kind}!` : kind;
        const n = this.groupN.get(key)!;
        if (n === 0) continue;
        const def = ENEMIES[kind];
        this.figureGroup(
          world,
          this.groups.get(key)!,
          n,
          def.color,
          def.scale * (elite ? 1.35 : 1),
          px,
          hi,
          elite ? '#ffd84d' : def.color,
        );
      }
    }
    const fn = this.groupN.get('flash')!;
    if (fn > 0)
      this.figureGroup(world, this.groups.get('flash')!, fn, '#ffffff', 1, px, false, '#fff');
    if (boss) this.drawBoss(boss, px, hi);
  }

  private figureGroup(
    world: World,
    idx: Int32Array,
    n: number,
    color: string,
    scale: number,
    px: number,
    hi: boolean,
    glowColor: string,
  ) {
    const { ctx } = this;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const e = world.enemies[idx[k]!]!;
      const grow = e.spawnT > 0 ? 1 - (e.spawnT / 0.35) * 0.7 : 1;
      figurePath(ctx, e.x, e.y, e.scale * grow, e.phase, px >= e.x ? 1 : -1, 'reach');
    }
    if (hi) {
      ctx.strokeStyle = glowColor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 8 * scale;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.4 * scale;
    ctx.stroke();
    // Heads.
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const e = world.enemies[idx[k]!]!;
      const s = e.scale * (e.spawnT > 0 ? 1 - (e.spawnT / 0.35) * 0.7 : 1);
      const lean = (px >= e.x ? 1 : -1) * 2.5 * s;
      const hx = e.x + lean;
      const hy = e.y - 37 * s;
      ctx.moveTo(hx + 6.5 * s, hy);
      ctx.arc(hx, hy, 6.5 * s, 0, Math.PI * 2);
    }
    ctx.fillStyle = color;
    ctx.fill();
    if (hi) {
      // Angry eyes.
      ctx.fillStyle = '#1a0f3d';
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const e = world.enemies[idx[k]!]!;
        if (e.spawnT > 0) continue;
        const f = px >= e.x ? 1 : -1;
        const s = e.scale;
        const hx = e.x + f * 2.5 * s + f * 2 * s;
        const hy = e.y - 38 * s;
        ctx.rect(hx - 1.2 * s, hy - 1.5 * s, 2.2 * s, 3 * s);
      }
      ctx.fill();
    }
  }

  private drawBoss(e: Enemy, px: number, hi: boolean) {
    const { ctx } = this;
    const s = e.scale;
    const g = this.glow('#ff2e97');
    ctx.drawImage(g, e.x - 70 * s, e.y - 20 * s - 70 * s, 140 * s, 140 * s);
    ctx.beginPath();
    figurePath(ctx, e.x, e.y, s, e.phase, px >= e.x ? 1 : -1, 'reach');
    if (hi) {
      ctx.strokeStyle = '#ff9bd0';
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = 9 * s;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = e.flash > 0.05 ? '#ffffff' : '#ff2e97';
    ctx.lineWidth = 3.6 * s;
    ctx.stroke();
    const f = px >= e.x ? 1 : -1;
    const hx = e.x + f * 2.5 * s;
    const hy = e.y - 37 * s;
    ctx.fillStyle = e.flash > 0.05 ? '#ffffff' : '#ff2e97';
    ctx.beginPath();
    ctx.arc(hx, hy, 6.5 * s, 0, Math.PI * 2);
    ctx.fill();
    // Crown.
    ctx.fillStyle = '#ffd84d';
    ctx.beginPath();
    ctx.moveTo(hx - 7 * s, hy - 5 * s);
    ctx.lineTo(hx - 7 * s, hy - 12 * s);
    ctx.lineTo(hx - 3.5 * s, hy - 8 * s);
    ctx.lineTo(hx, hy - 14 * s);
    ctx.lineTo(hx + 3.5 * s, hy - 8 * s);
    ctx.lineTo(hx + 7 * s, hy - 12 * s);
    ctx.lineTo(hx + 7 * s, hy - 5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1a0f3d';
    ctx.fillRect(hx + f * 2 * s - 1.5 * s, hy - 2 * s, 3 * s, 3.5 * s);
  }

  private drawPlayer(world: World, time: number) {
    const { ctx } = this;
    const p = world.player;
    if (world.dead) return;
    const blink = p.inv > 0.2 && Math.floor(time * 20) % 2 === 0;
    const face = Math.cos(p.facing) >= 0 ? 1 : -1;
    const phase = p.moving ? p.walk : 0;
    // Dash afterimages.
    if (p.dashT > 0) {
      for (let k = 1; k <= 3; k++) {
        ctx.globalAlpha = 0.25 / k;
        ctx.strokeStyle = '#7fe9ff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        figurePath(ctx, p.x - p.dashX * k * 16, p.y - p.dashY * k * 16, 1.05, phase, face, 'run');
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    const glow = this.glow('#5fe8ff');
    ctx.drawImage(glow, p.x - 50, p.y - 70, 100, 100);
    if (blink) ctx.globalAlpha = 0.45;
    // Bandana tails flowing behind.
    const hx = p.x + face * 1.5;
    const hy = p.y - 38;
    const back = -face;
    ctx.strokeStyle = '#ff3b6b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let k = 0; k < 2; k++) {
      const wave = Math.sin(time * 14 + k * 1.7) * 3;
      ctx.moveTo(hx + back * 5, hy - 2);
      ctx.quadraticCurveTo(
        hx + back * 12,
        hy - 4 + wave + k * 4,
        hx + back * 20,
        hy + 1 + wave * 1.5 + k * 5,
      );
    }
    ctx.stroke();
    // Body.
    ctx.beginPath();
    figurePath(ctx, p.x, p.y, 1.05, phase, face, p.swing > 0 ? 'strike' : 'run', p.aim, p.swing);
    ctx.strokeStyle = 'rgba(95,232,255,0.35)';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = p.flash > 0 ? '#ff8fa8' : '#ffffff';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = p.flash > 0 ? '#ff8fa8' : '#ffffff';
    ctx.beginPath();
    ctx.arc(hx, hy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff3b6b';
    ctx.fillRect(hx - 7, hy - 4, 14, 3);
    ctx.fillStyle = '#1a0f3d';
    ctx.fillRect(hx + face * 3 - 1, hy - 1, 2.2, 3);
    // Weapon in hand while striking.
    if (p.swing > 0) {
      const t = 1 - p.swing / 0.25;
      const a = p.aim - 1.3 + t * 2.6;
      const sx = p.x + face;
      const sy = p.y - 27;
      const len = 30;
      ctx.strokeStyle = WEAPONS.blade.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * 10, sy + Math.sin(a) * 10);
      ctx.lineTo(sx + Math.cos(a) * (10 + len), sy + Math.sin(a) * (10 + len));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ── Weapons and effects ────────────────────────────────────────────────────

  private drawAuraAndVortices(world: World, time: number) {
    const { ctx } = this;
    const p = world.player;
    if (world.auraRadius > 0) {
      const r = world.auraRadius;
      const g = ctx.createRadialGradient(p.x, p.y - 10, r * 0.2, p.x, p.y - 10, r);
      g.addColorStop(0, 'rgba(125,255,178,0.02)');
      g.addColorStop(0.8, 'rgba(125,255,178,0.16)');
      g.addColorStop(1, 'rgba(125,255,178,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 10, r, r * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(180,255,210,0.5)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 4; k++) {
        const a = time * 2 + (k * Math.PI) / 2;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - 10, r * 0.92, r * 0.74, 0, a, a + 0.7);
        ctx.stroke();
      }
    }
    for (const v of world.vortices) {
      const fade = Math.min(1, v.life / 0.4, (v.max - v.life) / 0.25);
      const r = v.radius * (0.6 + 0.4 * fade);
      const g = ctx.createRadialGradient(v.x, v.y, 0, v.x, v.y, r);
      g.addColorStop(0, `rgba(0,0,0,${0.85 * fade})`);
      g.addColorStop(0.35, `rgba(60,20,140,${0.6 * fade})`);
      g.addColorStop(1, 'rgba(143,123,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(v.x, v.y, r, r * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(190,170,255,${0.7 * fade})`;
      ctx.lineWidth = 3;
      for (let k = 0; k < 3; k++) {
        const a = -time * 5 + (k * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.ellipse(v.x, v.y, r * 0.7, r * 0.42, 0, a, a + 1.6);
        ctx.stroke();
      }
    }
  }

  private drawOrbs(world: World, hi: boolean) {
    const { ctx } = this;
    const g = this.glow('#d38bff');
    for (let i = 0; i < world.orbs.length; i += 2) {
      const x = world.orbs[i]!;
      const y = world.orbs[i + 1]!;
      if (hi) ctx.drawImage(g, x - 26, y - 26, 52, 52);
      ctx.fillStyle = '#f3dcff';
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b15cff';
      ctx.beginPath();
      ctx.arc(x - 2, y - 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawProjectiles(world: World, l: number, t: number, r: number, b: number, hi: boolean) {
    const { ctx } = this;
    ctx.lineCap = 'round';
    for (let i = 0; i < world.projectileCount; i++) {
      const p = world.projectiles[i]!;
      if (p.x < l || p.x > r || p.y < t || p.y > b) continue;
      const sp = Math.hypot(p.vx, p.vy) || 1;
      const ux = p.vx / sp;
      const uy = p.vy / sp;
      switch (p.kind) {
        case 'arrow':
          ctx.strokeStyle = '#f5e6c8';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * 22, p.y - uy * 22);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(p.x + ux * 7, p.y + uy * 7);
          ctx.lineTo(p.x - uy * 4, p.y + ux * 4);
          ctx.lineTo(p.x + uy * 4, p.y - ux * 4);
          ctx.fill();
          break;
        case 'bullet':
        case 'pellet':
          if (hi) {
            const g = this.glow(p.color);
            ctx.drawImage(g, p.x - 12, p.y - 12, 24, 24);
          }
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = p.kind === 'bullet' ? 3.5 : 3;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * 12, p.y - uy * 12);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          break;
        case 'rocket': {
          const g = this.glow('#ff8c42');
          ctx.drawImage(g, p.x - ux * 14 - 14, p.y - uy * 14 - 14, 28, 28);
          ctx.strokeStyle = '#d9e3f0';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * 14, p.y - uy * 14);
          ctx.lineTo(p.x + ux * 4, p.y + uy * 4);
          ctx.stroke();
          ctx.strokeStyle = '#ff3b3b';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(p.x + ux * 4, p.y + uy * 4);
          ctx.lineTo(p.x + ux * 8, p.y + uy * 8);
          ctx.stroke();
          break;
        }
        case 'fireball': {
          const g = this.glow('#ff6b3d');
          ctx.drawImage(g, p.x - 28, p.y - 28, 56, 56);
          ctx.fillStyle = '#fff1a8';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'spit': {
          const g = this.glow('#2ee6a6');
          ctx.drawImage(g, p.x - 16, p.y - 16, 32, 32);
          ctx.fillStyle = '#c9ffe9';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
      }
    }
  }

  private drawFx(world: World, hi: boolean) {
    const { ctx } = this;
    ctx.lineCap = 'round';
    for (const f of world.fx) {
      const u = 1 - f.life / f.max;
      switch (f.kind) {
        case 'slash': {
          const span = 1.25;
          const a0 = f.angle - span + u * 0.4;
          const a1 = f.angle + span * (0.3 + u);
          ctx.globalAlpha = 1 - u;
          if (hi) {
            ctx.strokeStyle = f.color;
            ctx.globalAlpha = (1 - u) * 0.35;
            ctx.lineWidth = 26;
            ctx.beginPath();
            ctx.ellipse(f.x, f.y, f.radius * 0.82, f.radius * 0.7, 0, a0, a1);
            ctx.stroke();
            ctx.globalAlpha = 1 - u;
          }
          ctx.strokeStyle = '#fffbe8';
          ctx.lineWidth = 7 * (1 - u) + 2;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, f.radius * 0.85, f.radius * 0.72, 0, a0, a1);
          ctx.stroke();
          break;
        }
        case 'thrust': {
          const ux = Math.cos(f.angle);
          const uy = Math.sin(f.angle);
          const len = f.radius * Math.min(1, u * 3);
          ctx.globalAlpha = 1 - u * 0.8;
          ctx.fillStyle = f.color;
          ctx.beginPath();
          ctx.moveTo(f.x - uy * 9, f.y + ux * 9);
          ctx.lineTo(f.x + ux * len, f.y + uy * len);
          ctx.lineTo(f.x + uy * 9, f.y - ux * 9);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.x + ux * len, f.y + uy * len);
          ctx.stroke();
          break;
        }
        case 'bolt': {
          ctx.globalAlpha = 1 - u * 0.7;
          for (const [w, c] of hi
            ? ([
                [9, f.color],
                [3, '#ffffff'],
              ] as const)
            : ([[3, '#ffffff']] as const)) {
            ctx.strokeStyle = c;
            ctx.lineWidth = w;
            if (w > 3) ctx.globalAlpha = (1 - u) * 0.45;
            ctx.beginPath();
            const pts = f.points;
            ctx.moveTo(pts[0]!, pts[1]!);
            for (let i = 2; i < pts.length; i += 2) {
              const x0 = pts[i - 2]!;
              const y0 = pts[i - 1]!;
              const x1 = pts[i]!;
              const y1 = pts[i + 1]!;
              const segs = 4;
              for (let s = 1; s <= segs; s++) {
                const k = s / segs;
                const j = s === segs ? 0 : (Math.random() - 0.5) * 18;
                ctx.lineTo(x0 + (x1 - x0) * k + j, y0 + (y1 - y0) * k + j);
              }
            }
            ctx.stroke();
            ctx.globalAlpha = 1 - u * 0.7;
          }
          break;
        }
        case 'nova': {
          const r = f.radius * (0.25 + 0.75 * Math.sqrt(u));
          ctx.globalAlpha = (1 - u) * 0.35;
          ctx.fillStyle = f.color;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y - 10, r, r * 0.78, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1 - u;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 4;
          ctx.stroke();
          break;
        }
        case 'blast': {
          const r = f.radius * (0.3 + 0.7 * Math.sqrt(u));
          const g = this.glow(f.color);
          ctx.globalAlpha = 1 - u;
          ctx.drawImage(g, f.x - r * 1.3, f.y - r * 1.3, r * 2.6, r * 2.6);
          ctx.fillStyle = '#fff4c2';
          ctx.globalAlpha = (1 - u) * 0.8;
          ctx.beginPath();
          ctx.arc(f.x, f.y, r * 0.45 * (1 - u), 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, r, r * 0.75, 0, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        case 'ring': {
          const r = f.radius * (0.2 + 0.8 * u);
          ctx.globalAlpha = 1 - u;
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y - 10, r, r * 0.75, 0, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawParticles(world: World, l: number, t: number, r: number, b: number, hi: boolean) {
    const { ctx } = this;
    ctx.globalCompositeOperation = 'lighter';
    const parts = world.particles;
    const stepBy = hi ? 1 : 2;
    for (let i = 0; i < parts.length; i += stepBy) {
      const p = parts[i]!;
      if (p.life <= 0 || p.x < l || p.x > r || p.y < t || p.y > b) continue;
      const a = p.life / p.max;
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      const s = p.size * (0.5 + a * 0.5);
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawTexts(world: World, hi: boolean) {
    const { ctx } = this;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    let drawn = 0;
    const limit = hi ? 60 : 25;
    for (const t of world.texts) {
      if (t.life <= 0 || drawn >= limit) continue;
      drawn++;
      const a = Math.min(1, t.life / 0.3);
      ctx.globalAlpha = a;
      ctx.font = t.crit ? '900 20px system-ui, sans-serif' : '800 14px system-ui, sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#1a0f3d';
      ctx.strokeText(String(t.value), t.x, t.y);
      ctx.fillStyle = t.crit ? '#ffd84d' : '#ffffff';
      ctx.fillText(String(t.value), t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  // ── Pickups ────────────────────────────────────────────────────────────────

  private drawDrops(world: World, l: number, t: number, r: number, b: number, time: number) {
    const { ctx } = this;
    for (let c = 0; c < GEM_COLORS.length; c++) {
      ctx.beginPath();
      let any = false;
      for (let i = 0; i < world.dropCount; i++) {
        const d = world.drops[i]!;
        if (d.kind !== 'gem' || d.x < l || d.x > r || d.y < t || d.y > b) continue;
        const tier = d.value >= 40 ? 3 : d.value >= 12 ? 2 : d.value >= 4 ? 1 : 0;
        if (tier !== c) continue;
        any = true;
        const s = 4 + tier * 1.5;
        const y = d.y - 6 + Math.sin(time * 4 + d.x * 0.05) * 1.5;
        ctx.moveTo(d.x, y - s * 1.4);
        ctx.lineTo(d.x + s, y);
        ctx.lineTo(d.x, y + s * 1.4);
        ctx.lineTo(d.x - s, y);
        ctx.closePath();
      }
      if (!any) continue;
      ctx.fillStyle = GEM_COLORS[c]!;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    for (let i = 0; i < world.dropCount; i++) {
      const d = world.drops[i]!;
      if (d.kind === 'gem' || d.x < l || d.x > r || d.y < t || d.y > b) continue;
      const y = d.y - 8 + Math.sin(time * 4 + d.x) * 2;
      if (d.kind === 'coin') {
        ctx.fillStyle = '#ffd84d';
        ctx.strokeStyle = '#b8860b';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(d.x, y, 6 * Math.abs(Math.cos(time * 3 + d.x)) + 1, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (d.kind === 'heart') {
        ctx.drawImage(this.glow('#ff6b9a'), d.x - 18, y - 18, 36, 36);
        ctx.fillStyle = '#ff3b6b';
        ctx.beginPath();
        ctx.moveTo(d.x, y + 7);
        ctx.bezierCurveTo(d.x - 12, y - 2, d.x - 6, y - 11, d.x, y - 4);
        ctx.bezierCurveTo(d.x + 6, y - 11, d.x + 12, y - 2, d.x, y + 7);
        ctx.fill();
      } else {
        ctx.drawImage(this.glow('#7fe9ff'), d.x - 18, y - 18, 36, 36);
        ctx.strokeStyle = '#ff3b3b';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(d.x, y, 6, Math.PI, 0);
        ctx.stroke();
        ctx.strokeStyle = '#e6eef7';
        ctx.beginPath();
        ctx.moveTo(d.x - 6, y);
        ctx.lineTo(d.x - 6, y + 4);
        ctx.moveTo(d.x + 6, y);
        ctx.lineTo(d.x + 6, y + 4);
        ctx.stroke();
      }
    }
  }

  private drawChests(world: World, time: number) {
    const { ctx } = this;
    for (const c of world.chests) {
      const s = c.boss ? 1.4 : 1;
      // Light beam.
      const beam = ctx.createLinearGradient(c.x, c.y - 160, c.x, c.y);
      beam.addColorStop(0, 'rgba(255,216,77,0)');
      beam.addColorStop(1, 'rgba(255,216,77,0.45)');
      ctx.fillStyle = beam;
      ctx.fillRect(c.x - 14 * s, c.y - 160, 28 * s, 160);
      ctx.drawImage(
        this.glow(c.boss ? '#ff6bd6' : '#ffd84d'),
        c.x - 50 * s,
        c.y - 60 * s,
        100 * s,
        100 * s,
      );
      const bob = Math.sin(time * 3) * 2;
      const w = 30 * s;
      const h = 20 * s;
      const x = c.x - w / 2;
      const y = c.y - h - 2 + bob;
      ctx.fillStyle = c.boss ? '#5b2a9c' : '#8a4b1f';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = c.boss ? '#7d3fd1' : '#a85d27';
      ctx.beginPath();
      ctx.ellipse(c.x, y, w / 2, 8 * s, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#ffd84d';
      ctx.fillRect(x, y - 1, w, 3 * s);
      ctx.fillRect(c.x - 2.5 * s, y - 6 * s, 5 * s, h + 6 * s);
      ctx.fillRect(c.x - 4 * s, y + 3 * s, 8 * s, 6 * s);
    }
  }

  /** Arrows at the screen edge pointing to chests and the boss when they are off screen. */
  private drawIndicators(world: World, camX: number, camY: number, zoom: number) {
    const targets: { x: number; y: number; color: string }[] = world.chests.map((c) => ({
      x: c.x,
      y: c.y,
      color: c.boss ? '#ff6bd6' : '#ffd84d',
    }));
    if (world.boss && !world.boss.dead)
      targets.push({ x: world.boss.x, y: world.boss.y, color: '#ff2e97' });
    const { ctx } = this;
    const halfW = this.w / 2;
    const halfH = this.h / 2;
    for (const t of targets) {
      const sx = (t.x - camX) * zoom;
      const sy = (t.y - camY) * zoom;
      if (Math.abs(sx) < halfW - 10 && Math.abs(sy) < halfH - 10) continue;
      const a = Math.atan2(sy, sx);
      const k = Math.min(
        (halfW - 28) / Math.abs(Math.cos(a) || 1e-6),
        (halfH - 28) / Math.abs(Math.sin(a) || 1e-6),
      );
      const x = halfW + Math.cos(a) * k;
      const y = halfH + Math.sin(a) * k;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.fillStyle = t.color;
      ctx.strokeStyle = '#1a0f3d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-8, -10);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-8, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  /** A soft radial glow sprite in one colour, made once and reused. */
  private glow(color: string): HTMLCanvasElement {
    let c = this.glows.get(color);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, hexA(color, 0.75));
    grad.addColorStop(0.35, hexA(color, 0.35));
    grad.addColorStop(1, hexA(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.glows.set(color, c);
    return c;
  }
}

// ── Stick figure geometry ────────────────────────────────────────────────────

/**
 * Adds one stick figure (legs, body and arms, without the head) to the current path.
 * `pose` 'reach' is the horde's grabbing shamble, 'run' the hero's run, and 'strike'
 * swings the leading arm through `aim`.
 */
export function figurePath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  phase: number,
  face: number,
  pose: 'reach' | 'run' | 'strike',
  aim = 0,
  swing = 0,
) {
  const sw = Math.sin(phase);
  const lean = face * (pose === 'reach' ? 2.5 : 1.5) * s;
  const hipX = x;
  const hipY = y - 16 * s;
  const neckX = x + lean;
  const neckY = y - 30 * s;
  // Legs.
  ctx.moveTo(x + sw * 7 * s, y - Math.max(0, Math.cos(phase)) * 3 * s);
  ctx.lineTo(hipX, hipY);
  ctx.lineTo(x - sw * 7 * s, y - Math.max(0, -Math.cos(phase)) * 3 * s);
  // Body.
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(neckX, neckY);
  // Arms.
  const shX = neckX;
  const shY = neckY + 3 * s;
  if (pose === 'reach') {
    ctx.moveTo(shX + face * 12 * s, shY + (3 + sw * 3) * s);
    ctx.lineTo(shX, shY);
    ctx.lineTo(shX + face * 10 * s, shY + (7 - sw * 3) * s);
  } else if (pose === 'strike') {
    const t = 1 - swing / 0.25;
    const a = aim - 1.3 + t * 2.6;
    ctx.moveTo(shX + Math.cos(a) * 13 * s, shY + Math.sin(a) * 13 * s);
    ctx.lineTo(shX, shY);
    ctx.lineTo(shX - face * 8 * s, shY + 9 * s);
  } else {
    ctx.moveTo(shX + sw * 9 * s, shY + 10 * s);
    ctx.lineTo(shX, shY);
    ctx.lineTo(shX - sw * 9 * s, shY + 10 * s);
  }
}

// ── Pre-painted art ──────────────────────────────────────────────────────────

function hash2(x: number, y: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** A seamless neon-meadow ground tile, drawn at double resolution. */
function paintGroundTile(): HTMLCanvasElement {
  const size = TILE * 2;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2a1760';
  g.fillRect(0, 0, size, size);
  let seed = 1234;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // Soft colour pools, wrapped so the tile is seamless.
  const pools = ['#3d1f8a', '#173f7a', '#5b1f6e', '#1f5a6e'];
  for (let i = 0; i < 9; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 120 + rnd() * 200;
    const col = pools[i % pools.length]!;
    for (const ox of [-size, 0, size])
      for (const oy of [-size, 0, size]) {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grad.addColorStop(0, hexA(col, 0.7));
        grad.addColorStop(1, hexA(col, 0));
        g.fillStyle = grad;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
  }
  // Hex grid lines.
  g.strokeStyle = 'rgba(255,255,255,0.05)';
  g.lineWidth = 2;
  const hs = size / 6;
  for (let row = -1; row <= 7; row++)
    for (let col = -1; col <= 7; col++) {
      const cx = col * hs + (row % 2 ? hs / 2 : 0);
      const cy = row * hs * 0.87;
      g.beginPath();
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const px = cx + Math.cos(a) * hs * 0.5;
        const py = cy + Math.sin(a) * hs * 0.5;
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.stroke();
    }
  // Tiny glowing flowers and sparkles.
  const petals = ['#ff6bd6', '#5fd3ff', '#ffd84d', '#7dffb2', '#ff8c42'];
  for (let i = 0; i < 24; i++) {
    const x = 10 + rnd() * (size - 20);
    const y = 10 + rnd() * (size - 20);
    const col = petals[i % petals.length]!;
    if (i % 2 === 0) {
      g.fillStyle = hexA(col, 0.6);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        g.beginPath();
        g.arc(x + Math.cos(a) * 4, y + Math.sin(a) * 4, 3, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#fff6c2';
      g.beginPath();
      g.arc(x, y, 2.5, 0, Math.PI * 2);
      g.fill();
    } else {
      g.fillStyle = hexA(col, 0.18);
      g.beginPath();
      g.arc(x, y, 2 + rnd() * 1.5, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Grass tufts.
  g.strokeStyle = 'rgba(125,255,178,0.22)';
  g.lineWidth = 2.5;
  g.lineCap = 'round';
  for (let i = 0; i < 60; i++) {
    const x = 10 + rnd() * (size - 20);
    const y = 10 + rnd() * (size - 20);
    g.beginPath();
    g.moveTo(x - 4, y);
    g.lineTo(x - 6, y - 8);
    g.moveTo(x, y);
    g.lineTo(x, y - 11);
    g.moveTo(x + 4, y);
    g.lineTo(x + 6, y - 8);
    g.stroke();
  }
  return c;
}

/** Glowing crystals, mushrooms and ancient pillars scattered over the field. */
function paintDecorations(): HTMLCanvasElement[] {
  const make = (w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = w * 2;
    c.height = h * 2;
    const g = c.getContext('2d')!;
    g.scale(2, 2);
    paint(g);
    return c;
  };
  const crystal = (col: string) =>
    make(90, 110, (g) => {
      const glow = g.createRadialGradient(45, 80, 0, 45, 80, 45);
      glow.addColorStop(0, hexA(col, 0.5));
      glow.addColorStop(1, hexA(col, 0));
      g.fillStyle = glow;
      g.fillRect(0, 30, 90, 80);
      const shards: [number, number, number][] = [
        [45, 100, 70],
        [30, 102, 45],
        [60, 102, 50],
      ];
      for (const [x, y, h] of shards) {
        const grad = g.createLinearGradient(x - 9, 0, x + 9, 0);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.4, col);
        grad.addColorStop(1, hexA(col, 0.6));
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(x - 9, y);
        g.lineTo(x - 7, y - h * 0.75);
        g.lineTo(x, y - h);
        g.lineTo(x + 7, y - h * 0.75);
        g.lineTo(x + 9, y);
        g.closePath();
        g.fill();
      }
    });
  const mushroom = (col: string) =>
    make(70, 70, (g) => {
      g.fillStyle = '#efe3ff';
      g.fillRect(31, 36, 8, 30);
      const glow = g.createRadialGradient(35, 34, 0, 35, 34, 34);
      glow.addColorStop(0, hexA(col, 0.6));
      glow.addColorStop(1, hexA(col, 0));
      g.fillStyle = glow;
      g.fillRect(0, 0, 70, 70);
      g.fillStyle = col;
      g.beginPath();
      g.ellipse(35, 36, 24, 14, 0, Math.PI, 0);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.8)';
      for (const [x, y] of [
        [26, 30],
        [38, 26],
        [46, 32],
      ] as const) {
        g.beginPath();
        g.arc(x, y, 2.6, 0, Math.PI * 2);
        g.fill();
      }
    });
  const pillar = make(60, 130, (g) => {
    g.fillStyle = '#6e5a9e';
    g.fillRect(14, 20, 32, 104);
    g.fillStyle = '#8b77c2';
    g.fillRect(10, 112, 40, 14);
    g.fillRect(10, 14, 40, 10);
    g.fillStyle = '#5a4886';
    g.fillRect(22, 26, 3, 84);
    g.fillRect(35, 26, 3, 84);
    g.fillStyle = '#7dffb2';
    g.shadowColor = '#7dffb2';
    g.shadowBlur = 8;
    g.fillRect(27, 50, 6, 6);
    g.fillRect(27, 74, 6, 6);
  });
  return [
    crystal('#5fd3ff'),
    crystal('#ff6bd6'),
    mushroom('#ffd84d'),
    mushroom('#7dffb2'),
    pillar,
    crystal('#c77dff'),
  ];
}

export function enemyColor(kind: EnemyKind) {
  return ENEMIES[kind].color;
}
