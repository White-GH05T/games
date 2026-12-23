/**
 * Draws Sticky Fight on a 2D canvas. Built for big crowds: enemies of one kind are drawn as
 * a single batched path, glows are pre-rendered sprites, and anything off screen is skipped.
 */

import {
  COSTUMES,
  ENEMIES,
  ENEMY_KINDS,
  PLAYER_COLORS,
  WEAPONS,
  type CostumeDef,
  type EnemyKind,
  type WeaponId,
} from './content';
import type { World } from './world';
import { MAX_ENEMIES, REVIVE_TIME, type Enemy, type Fighter, type Player } from './world';

export type Quality = 'high' | 'low';

const GEM_COLORS = ['#5fd3ff', '#7dffb2', '#ff6bd6', '#ffd84d'];
/** Spacing of the faint floor grid that shows the arena moving. */
const GRID = 96;

export class StickyRenderer {
  quality: Quality = 'high';
  /** What each player wears. */
  costumes: CostumeDef[] = [COSTUMES.classic];
  private w = 1;
  private h = 1;
  private dpr = 1;
  private readonly glows = new Map<string, HTMLCanvasElement>();
  private vignette: HTMLCanvasElement | null = null;
  private readonly groups = new Map<string, Int32Array>();
  private readonly groupN = new Map<string, number>();

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  /** Batching buffers for the horde, made on the first fight frame (previews never need them). */
  private ensureGroups() {
    if (this.groups.size > 0) return;
    for (const kind of ENEMY_KINDS) {
      for (const key of [kind, `${kind}!`]) {
        this.groups.set(key, new Int32Array(MAX_ENEMIES));
        this.groupN.set(key, 0);
      }
    }
    this.groups.set('flash', new Int32Array(MAX_ENEMIES));
    this.groupN.set('flash', 0);
  }

  /**
   * Draws the fighter alone, centred, in a costume with a weapon in hand: the Wardrobe's
   * previews. The canvas should already be sized by `resize`.
   */
  drawPortrait(look: CostumeDef, held: WeaponId, time: number) {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const k = Math.min(this.w / 70, this.h / 84);
    ctx.save();
    ctx.translate(this.w / 2 - 4 * k, this.h - 10 * k);
    ctx.scale(k, k);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const glow = this.glow(look.glow);
    ctx.drawImage(glow, -40, -64, 80, 80);
    this.drawFighter(look, 0, 0, Math.sin(time * 2) * 0.3, 1, 'run', 0, 0, time, false);
    this.drawHeld(held, 1, -27, Math.PI / 2 - 0.9, 1);
    ctx.restore();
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
    ctx.fillStyle = '#000000';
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
    this.drawAuraAndVortices(world, time);
    this.drawDrops(world, left, top, right, bottom, time);
    this.drawChests(world, time);
    this.drawShadows(world, left - 60, top - 60, right + 60, bottom + 120);
    this.drawEnemies(world, left - 60, top - 20, right + 60, bottom + 140, hi);
    this.drawStatus(world, left - 60, top - 20, right + 60, bottom + 140, time);
    this.drawClones(world, time, hi);
    // Whoever stands further back is drawn first.
    const fighters = world.coop
      ? [...world.fighters].sort((a, b) => a.player.y - b.player.y)
      : world.fighters;
    if (world.coop) for (const f of fighters) this.drawMarker(world, f, time);
    for (const f of fighters) this.drawPlayer(world, f, time);
    for (const f of fighters) {
      this.drawDefence(f, time);
      this.drawBeams(f, time, hi);
      this.drawFlails(f);
      this.drawOrbs(f, hi);
    }
    this.drawProjectiles(world, left - 40, top - 40, right + 40, bottom + 40, hi);
    this.drawMeteors(world, hi);
    this.drawWaves(world, time, hi);
    this.drawStrikes(world, time);
    this.drawLasers(world, time, hi);
    this.drawFx(world, hi);
    this.drawParticles(world, left, top, right, bottom, hi);
    this.drawTexts(world, hi);
    if (world.dead) this.drawKillerMark(world, time);
    ctx.restore();

    if (!world.dead) this.drawIndicators(world, camX, camY, zoom);
    this.drawVignette(world);
    if (world.dead) this.drawDeathCam(world);
    if (world.flash > 0) {
      // The nuke's flash: white, fading through gold.
      ctx.fillStyle = `rgba(255,248,220,${Math.min(0.75, world.flash * world.flash * 0.75)})`;
      ctx.fillRect(0, 0, this.w, this.h);
    }
  }

  // ── Background ─────────────────────────────────────────────────────────────

  /** A plain black floor with a faint grid, so movement still reads without busy colours. */
  private drawGround(left: number, top: number, right: number, bottom: number) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(left / GRID) * GRID; x <= right; x += GRID) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = Math.floor(top / GRID) * GRID; y <= bottom; y += GRID) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
  }

  private drawVignette(world: World) {
    const { ctx } = this;
    if (!this.vignette) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(128, 128, 60, 128, 128, 182);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.6)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
      this.vignette = c;
    }
    ctx.drawImage(this.vignette, 0, 0, this.w, this.h);
    // Red edges when someone still standing is hit or close to falling.
    let a = 0;
    for (const f of world.fighters) {
      if (f.down && !world.dead) continue;
      const hpPct = f.player.hp / f.stats.maxHp;
      a = Math.max(a, hpPct < 0.3 ? (0.3 - hpPct) * 1.4 : 0, f.player.flash * 1.2);
    }
    if (a > 0) {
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
    for (const { player: p } of world.fighters) {
      ctx.moveTo(p.x + 11, p.y);
      ctx.ellipse(p.x, p.y, 11, 4.5, 0, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  private drawEnemies(world: World, l: number, t: number, r: number, b: number, hi: boolean) {
    const { ctx } = this;
    this.ensureGroups();
    for (const key of this.groupN.keys()) this.groupN.set(key, 0);
    let boss: Enemy | null = null;
    const tanks: Enemy[] = [];
    for (let i = 0; i < world.enemyCount; i++) {
      const e = world.enemies[i]!;
      if (e.x < l || e.x > r || e.y < t || e.y > b) continue;
      if (e.kind === 'boss') {
        boss = e;
        continue;
      }
      if (e.kind === 'tank') {
        tanks.push(e);
        continue;
      }
      const key = e.flash > 0.06 ? 'flash' : e.elite ? `${e.kind}!` : e.kind;
      const n = this.groupN.get(key)!;
      this.groups.get(key)![n] = i;
      this.groupN.set(key, n + 1);
    }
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
          hi,
          elite ? '#ffd84d' : def.color,
        );
      }
    }
    const fn = this.groupN.get('flash')!;
    if (fn > 0) this.figureGroup(world, this.groups.get('flash')!, fn, '#ffffff', 1, false, '#fff');
    for (const kind of ['zombie', 'soldier', 'samurai'] as const)
      for (const key of [kind, `${kind}!`]) {
        const n = this.groupN.get(key)!;
        if (n > 0) this.drawGear(world, kind, this.groups.get(key)!, n);
      }
    for (const e of tanks) this.drawTank(e, world.target(e.x, e.y).player, hi);
    if (boss) this.drawBoss(boss, world.target(boss.x, boss.y).player.x, hi);
  }

  /** Helmets and rifles for soldiers, straw hats and katanas for samurai, red eyes for zombies. */
  private drawGear(
    world: World,
    kind: 'zombie' | 'soldier' | 'samurai',
    idx: Int32Array,
    n: number,
  ) {
    const { ctx } = this;
    if (kind === 'zombie') {
      ctx.fillStyle = '#ff2d2d';
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const e = world.enemies[idx[k]!]!;
        if (e.spawnT > 0) continue;
        const f = world.target(e.x, e.y).player.x >= e.x ? 1 : -1;
        const s = e.scale;
        const hx = e.x + f * 4.5 * s;
        const hy = e.y - 38 * s;
        ctx.moveTo(hx + 1.8 * s, hy);
        ctx.arc(hx, hy, 1.8 * s, 0, Math.PI * 2);
      }
      ctx.fill();
      return;
    }
    for (let k = 0; k < n; k++) {
      const e = world.enemies[idx[k]!]!;
      if (e.spawnT > 0) continue;
      const target = world.target(e.x, e.y).player;
      const s = e.scale;
      const f = target.x >= e.x ? 1 : -1;
      const hx = e.x + f * 2.5 * s;
      const hy = e.y - 37 * s;
      const shX = e.x + f * 2.5 * s;
      const shY = e.y - 27 * s;
      if (kind === 'soldier') {
        // Rifle pointed at the player.
        const a = Math.atan2(target.y - 18 - shY, target.x - shX);
        ctx.strokeStyle = '#2a2f24';
        ctx.lineWidth = 3.4 * s;
        ctx.beginPath();
        ctx.moveTo(shX - Math.cos(a) * 6 * s, shY - Math.sin(a) * 6 * s);
        ctx.lineTo(shX + Math.cos(a) * 20 * s, shY + Math.sin(a) * 20 * s);
        ctx.stroke();
        // Helmet.
        ctx.fillStyle = '#4b5a2a';
        ctx.beginPath();
        ctx.ellipse(hx, hy - 2 * s, 8.5 * s, 6 * s, 0, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(hx - 9.5 * s, hy - 2.4 * s, 19 * s, 2 * s);
      } else {
        // Katana raised over the shoulder.
        const a =
          e.charge < 0 ? Math.atan2(target.y - shY, target.x - shX) : -Math.PI / 2 - f * 0.6;
        ctx.strokeStyle = '#e6eef8';
        ctx.lineWidth = 2.6 * s;
        ctx.beginPath();
        ctx.moveTo(shX + Math.cos(a) * 4 * s, shY + Math.sin(a) * 4 * s);
        ctx.lineTo(shX + Math.cos(a) * 30 * s, shY + Math.sin(a) * 30 * s);
        ctx.stroke();
        ctx.strokeStyle = '#1a0f0f';
        ctx.lineWidth = 3.4 * s;
        ctx.beginPath();
        ctx.moveTo(shX, shY);
        ctx.lineTo(shX + Math.cos(a) * 5 * s, shY + Math.sin(a) * 5 * s);
        ctx.stroke();
        // Kasa straw hat.
        ctx.fillStyle = '#e8c873';
        ctx.beginPath();
        ctx.moveTo(hx - 13 * s, hy - 1 * s);
        ctx.lineTo(hx, hy - 10 * s);
        ctx.lineTo(hx + 13 * s, hy - 1 * s);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#8a6a2a';
        ctx.lineWidth = 1.2 * s;
        ctx.stroke();
      }
    }
  }

  /** A tank: tracks, hull, turret, and a cannon that follows the player. */
  private drawTank(e: Enemy, target: { x: number; y: number }, hi: boolean) {
    const { ctx } = this;
    const s = e.scale / 2.1;
    const grow = e.spawnT > 0 ? 1 - (e.spawnT / 0.35) * 0.7 : 1;
    const flash = e.flash > 0.05;
    const body = flash ? '#ffffff' : e.elite ? '#c9b24a' : ENEMIES.tank.color;
    const x = e.x;
    const y = e.y;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s * grow, s * grow);
    if (hi) {
      const g = this.glow('#9fd36a');
      ctx.globalAlpha = 0.35;
      ctx.drawImage(g, -70, -80, 140, 110);
      ctx.globalAlpha = 1;
    }
    // Tracks.
    ctx.fillStyle = '#2b2f25';
    roundRect(ctx, -44, -16, 88, 18, 9);
    ctx.fill();
    ctx.fillStyle = '#5b6150';
    const roll = (e.phase * 6) % 12;
    for (let wx = -38 + roll; wx < 40; wx += 12) {
      ctx.beginPath();
      ctx.arc(wx, -7, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Hull.
    ctx.fillStyle = body;
    roundRect(ctx, -40, -34, 80, 20, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(-40, -18, 80, 4);
    // Cannon toward the player.
    const a = Math.atan2(target.y - 16 - (y - 44 * s), target.x - x);
    ctx.strokeStyle = flash ? '#ffffff' : '#3d4a26';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -44);
    ctx.lineTo(Math.cos(a) * 46, -44 + Math.sin(a) * 30);
    ctx.stroke();
    // Turret.
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, -44, 20, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.ellipse(-5, -48, 8, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    // A red star on the hull.
    ctx.fillStyle = '#ff3b3b';
    star(ctx, 22, -24, 5);
    ctx.fill();
    ctx.restore();
  }

  private figureGroup(
    world: World,
    idx: Int32Array,
    n: number,
    color: string,
    scale: number,
    hi: boolean,
    glowColor: string,
  ) {
    const { ctx } = this;
    /** Which way it looks: toward the fighter it is after. */
    const facing = (e: Enemy) => (world.target(e.x, e.y).player.x >= e.x ? 1 : -1);
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const e = world.enemies[idx[k]!]!;
      const grow = e.spawnT > 0 ? 1 - (e.spawnT / 0.35) * 0.7 : 1;
      figurePath(ctx, e.x, e.y, e.scale * grow, e.phase, facing(e), 'reach');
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
      const lean = facing(e) * 2.5 * s;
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
        const f = facing(e);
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

  /** The Guardian Barrier bubble and the Deflector's range around the player. */
  private drawDefence(f: Fighter, time: number) {
    if (f.down) return;
    const { ctx } = this;
    const p = f.player;
    const s = f.stats;
    const cy = p.y - 18;
    if (s.deflect > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(127,233,255,0.18)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 10]);
      ctx.lineDashOffset = -time * 30;
      ctx.beginPath();
      ctx.arc(p.x, cy, s.deflectR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (p.barrier > 0) {
      const r = 30 + Math.sin(time * 4) * 1.5;
      const g = ctx.createRadialGradient(p.x, cy, r * 0.55, p.x, cy, r);
      g.addColorStop(0, 'rgba(127,233,255,0)');
      g.addColorStop(1, 'rgba(127,233,255,0.28)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190,245,255,0.85)';
      ctx.lineWidth = p.barrier > 1 ? 3 : 1.8;
      ctx.stroke();
    }
  }

  /** Shadow Clones: dark purple copies of the fighter. */
  private drawClones(world: World, time: number, hi: boolean) {
    if (world.clones.length === 0) return;
    const { ctx } = this;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const c of world.clones) {
      const fade = Math.min(1, c.life / 0.6, (c.max - c.life) / 0.3 + 0.2);
      const face = Math.cos(c.facing) >= 0 ? 1 : -1;
      if (hi) {
        const g = this.glow('#b06bff');
        ctx.globalAlpha = 0.6 * fade;
        ctx.drawImage(g, c.x - 44, c.y - 64, 88, 88);
      }
      ctx.globalAlpha = 0.85 * fade;
      ctx.strokeStyle = '#3a1466';
      ctx.lineWidth = 7;
      ctx.beginPath();
      figurePath(
        ctx,
        c.x,
        c.y,
        1.05,
        c.walk,
        face,
        c.swing > 0 ? 'strike' : 'run',
        c.facing,
        c.swing,
      );
      ctx.stroke();
      ctx.strokeStyle = '#c99bff';
      ctx.lineWidth = 3.6;
      ctx.stroke();
      ctx.fillStyle = '#c99bff';
      ctx.beginPath();
      ctx.arc(c.x + face * 1.5, c.y - 38, 6.8, 0, Math.PI * 2);
      ctx.fill();
      // Glowing eyes.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(c.x + face * 4 - 1, c.y - 40 + Math.sin(time * 3) * 0.3, 2.4, 2.4);
    }
    ctx.globalAlpha = 1;
  }

  /** Orbital Lasers: a beam from the sky with a burning spot where it touches down. */
  private drawLasers(world: World, time: number, hi: boolean) {
    if (world.lasers.length === 0) return;
    const { ctx } = this;
    for (const l of world.lasers) {
      const fade = Math.min(1, l.life / 0.25, (l.max - l.life) / 0.15);
      const wob = 1 + Math.sin(time * 40) * 0.08;
      const w = l.width * wob;
      const top = l.y - 1400;
      ctx.globalAlpha = 0.35 * fade;
      ctx.fillStyle = '#ff3df2';
      ctx.fillRect(l.x - w * 0.9, top, w * 1.8, l.y - top);
      ctx.globalAlpha = 0.85 * fade;
      ctx.fillStyle = '#ffc4fb';
      ctx.fillRect(l.x - w * 0.35, top, w * 0.7, l.y - top);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(l.x - w * 0.12, top, w * 0.24, l.y - top);
      if (hi) {
        const g = this.glow('#ff3df2');
        ctx.globalAlpha = fade;
        ctx.drawImage(g, l.x - w * 2.4, l.y - w * 1.6, w * 4.8, w * 3.2);
      }
      ctx.globalAlpha = 0.9 * fade;
      ctx.fillStyle = '#fff0fe';
      ctx.beginPath();
      ctx.ellipse(l.x, l.y, w * 1.1, w * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Co-op: a coloured ring under each fighter, a name over the head, and help for the fallen. */
  private drawMarker(world: World, f: Fighter, time: number) {
    const { ctx } = this;
    const p = f.player;
    const color = PLAYER_COLORS[f.index] ?? PLAYER_COLORS[0];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!f.down) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 20, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      this.nameTag(`P${f.index + 1}`, p.x, p.y - 62, color);
      return;
    }
    if (world.dead) return;
    // Fallen: a ring to stand in that fills up while a partner helps.
    const pulse = 1 + Math.sin(time * 5) * 0.04;
    ctx.strokeStyle = hexA(color, 0.5);
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 75 * pulse, 48 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (f.reviveT > 0) {
      ctx.strokeStyle = '#7dffb2';
      ctx.lineWidth = 6;
      ctx.beginPath();
      const from = -Math.PI / 2;
      ctx.ellipse(
        p.x,
        p.y,
        75,
        48,
        0,
        from,
        from + Math.PI * 2 * Math.min(1, f.reviveT / REVIVE_TIME),
      );
      ctx.stroke();
    }
    this.nameTag(f.reviveT > 0 ? 'HOLD ON…' : `HELP P${f.index + 1}!`, p.x, p.y - 66, color);
  }

  private nameTag(text: string, x: number, y: number, color: string) {
    const { ctx } = this;
    ctx.font = '900 12px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 8, w, 16, 8);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(text, x, y + 0.5);
  }

  private drawPlayer(world: World, f: Fighter, time: number) {
    const { ctx } = this;
    const p = f.player;
    const look = this.costumes[f.index] ?? this.costumes[0]!;
    if (f.down) {
      this.drawFallen(f, look, world.dead ? time * 0.2 : time);
      return;
    }
    const blink = p.inv > 0.2 && Math.floor(time * 20) % 2 === 0;
    const face = Math.cos(p.facing) >= 0 ? 1 : -1;
    const phase = p.moving ? p.walk : 0;
    if (look.trail !== 'none' && (p.moving || p.dashT > 0)) this.drawTrail(look, p, time);
    // Dash afterimages.
    if (p.dashT > 0) {
      for (let k = 1; k <= 3; k++) {
        ctx.globalAlpha = 0.25 / k;
        ctx.strokeStyle = look.glow;
        ctx.lineWidth = 4;
        ctx.beginPath();
        figurePath(ctx, p.x - p.dashX * k * 16, p.y - p.dashY * k * 16, 1.05, phase, face, 'run');
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    const glow = this.glow(look.glow);
    ctx.drawImage(glow, p.x - 50, p.y - 70, 100, 100);
    if (blink) ctx.globalAlpha = 0.45;
    this.drawFighter(
      look,
      p.x,
      p.y,
      phase,
      face,
      p.swing > 0 ? 'strike' : 'run',
      p.aim,
      p.swing,
      time,
      p.flash > 0,
    );
    // The weapon in hand: swung while striking, held low otherwise.
    const sx = p.x + face;
    const sy = p.y - 27;
    if (p.swing > 0) {
      const t = 1 - Math.min(1, p.swing / 0.25);
      this.drawHeld(p.held, sx, sy, p.aim - 1.3 + t * 2.6, face);
    } else if (p.held !== 'flail' || f.flails.length === 0) {
      this.drawHeld(p.held, sx, sy, Math.PI / 2 - face * 0.9, face);
    }
    ctx.globalAlpha = 1;
  }

  /** The fighter in a costume: cape, stick body, head and hat. */
  private drawFighter(
    look: CostumeDef,
    x: number,
    y: number,
    phase: number,
    face: number,
    pose: 'run' | 'strike' | 'reach',
    aim: number,
    swing: number,
    time: number,
    hurt: boolean,
  ) {
    const { ctx } = this;
    const body = hurt ? '#ff8fa8' : paint(look.body, time, 0);
    const accent = paint(look.accent, time, 120);
    const hx = x + face * 1.5;
    const hy = y - 38;
    if (look.cape) {
      // A cape from the shoulders, flowing behind and rippling as he runs.
      const nx = x + face * 1.6;
      const ny = y - 29;
      const wave = Math.sin(time * 9 + phase) * 3;
      ctx.fillStyle = look.cape;
      ctx.beginPath();
      ctx.moveTo(nx + face * 3, ny);
      ctx.quadraticCurveTo(nx - face * 10, ny + 8, nx - face * (17 + wave), y - 4 + wave * 0.5);
      ctx.lineTo(nx - face * (6 + wave * 0.4), y - 7);
      ctx.quadraticCurveTo(nx - face * 2, ny + 10, nx - face * 3, ny);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (look.hat === 'bandana' || look.hat === 'ninja') {
      // Headband tails flowing behind.
      const back = -face;
      const long = look.hat === 'ninja' ? 1.5 : 1;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let k = 0; k < 2; k++) {
        const wave = Math.sin(time * 14 + k * 1.7) * 3;
        ctx.moveTo(hx + back * 5, hy - 2);
        ctx.quadraticCurveTo(
          hx + back * 12 * long,
          hy - 4 + wave + k * 4,
          hx + back * 20 * long,
          hy + 1 + wave * 1.5 + k * 5,
        );
      }
      ctx.stroke();
    }
    ctx.beginPath();
    figurePath(ctx, x, y, 1.05, phase, face, pose, aim, swing);
    ctx.strokeStyle = hexA(look.glow, 0.35);
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = body;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(hx, hy, 7, 0, Math.PI * 2);
    ctx.fill();
    drawHat(ctx, look, hx, hy, face, time, body, accent);
  }

  /** What streams behind the fighter while running: sparks, flames, shadows or a rainbow. */
  private drawTrail(look: CostumeDef, p: Player, time: number) {
    const { ctx } = this;
    let dx = p.dashT > 0 ? p.dashX : p.moveX;
    let dy = p.dashT > 0 ? p.dashY : p.moveY;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const face = Math.cos(p.facing) >= 0 ? 1 : -1;
    switch (look.trail) {
      case 'shadow':
        ctx.lineWidth = 4;
        for (let k = 1; k <= 3; k++) {
          ctx.globalAlpha = 0.3 / k;
          ctx.strokeStyle = look.glow;
          ctx.beginPath();
          figurePath(
            ctx,
            p.x - dx * k * 13,
            p.y - dy * k * 13,
            1.05,
            p.walk - k * 0.6,
            face,
            'run',
          );
          ctx.stroke();
        }
        break;
      case 'spark':
        for (let k = 1; k <= 7; k++) {
          const j = Math.sin(time * 37 + k * 2.3) * 5;
          ctx.globalAlpha = Math.max(0, 0.9 - k * 0.12);
          ctx.fillStyle = k % 2 ? look.glow : '#ffffff';
          ctx.beginPath();
          ctx.arc(
            p.x - dx * k * 9 - dy * j,
            p.y - 18 - dy * k * 9 + dx * j,
            3.2 - k * 0.3,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
        break;
      case 'fire':
        for (let k = 1; k <= 7; k++) {
          const flick = Math.sin(time * 30 + k * 1.9) * 2;
          ctx.globalAlpha = Math.max(0, 0.75 - k * 0.09);
          ctx.fillStyle = k < 3 ? '#ffe07a' : k < 5 ? '#ff8a1a' : '#ff3b1a';
          ctx.beginPath();
          ctx.arc(
            p.x - dx * k * 8,
            p.y - 10 - dy * k * 8 - k * 1.5 + flick,
            8 - k * 0.8,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
        break;
      case 'rainbow':
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        for (let k = 0; k < 7; k++) {
          ctx.globalAlpha = Math.max(0, 0.8 - k * 0.1);
          ctx.strokeStyle = `hsl(${(time * 200 + k * 45) % 360},100%,62%)`;
          ctx.beginPath();
          ctx.moveTo(p.x - dx * k * 9, p.y - 18 - dy * k * 9);
          ctx.lineTo(p.x - dx * (k + 1) * 9, p.y - 18 - dy * (k + 1) * 9);
          ctx.stroke();
        }
        break;
      case 'none':
        break;
    }
    ctx.globalAlpha = 1;
  }

  /** The fatal hit: the fighter topples over, away from the killer, and drops the weapon. */
  private drawFallen(f: Fighter, look: CostumeDef, time: number) {
    const { ctx } = this;
    const p = f.player;
    const dir = f.downDir;
    const t = f.downT;
    // Falls with gravity, lands, and settles with a small bounce.
    const fall = Math.min(1, t / 0.5);
    let angle = (Math.PI / 2) * fall * fall;
    if (t > 0.5) angle -= Math.sin((t - 0.5) * 18) * Math.exp(-(t - 0.5) * 6) * 0.12;
    if (t > 0.45) {
      // A dark pool spreads under the body.
      const r = Math.min(1, (t - 0.45) / 0.8);
      ctx.fillStyle = 'rgba(200,20,50,0.35)';
      ctx.beginPath();
      ctx.ellipse(p.x + dir * 22, p.y + 2, 26 * r, 7 * r, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const glow = this.glow('#ff2d55');
    ctx.globalAlpha = 0.6;
    ctx.drawImage(glow, p.x - 45 + dir * 18 * fall, p.y - 55 + 30 * fall, 90, 90);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(dir * angle);
    ctx.translate(-p.x, -p.y);
    this.drawFighter(look, p.x, p.y, 0.9, -dir, 'reach', 0, 0, time, false);
    ctx.restore();
    // The weapon flies out of his hand and spins to the ground.
    const u = Math.min(1, t / 0.7);
    const wx = p.x + dir * (14 + 46 * u);
    const wy = p.y - 30 + 46 * u * u - 34 * Math.sin(u * Math.PI);
    // It spins while it flies, then lies still.
    this.drawHeld(p.held, wx, wy, Math.min(t, 0.7) * 9 * dir, dir);
  }

  /** A red target on whatever landed the killing blow. */
  private drawKillerMark(world: World, time: number) {
    const k = world.killer;
    if (!k) return;
    const { ctx } = this;
    const pulse = 1 + Math.sin(time * 8) * 0.08;
    const r = (k.enemy ? Math.max(22, k.enemy.radius * 1.6) : 26) * pulse;
    const cy = k.y - (k.enemy ? 14 * k.enemy.scale : 0);
    ctx.strokeStyle = 'rgba(255,45,85,0.95)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 6]);
    ctx.beginPath();
    ctx.ellipse(k.x, cy, r, r * 0.9, time * 0.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // An arrow pointing down at it.
    const ay = cy - r - 14 + Math.sin(time * 6) * 3;
    ctx.fillStyle = '#ff2d55';
    ctx.beginPath();
    ctx.moveTo(k.x, ay + 10);
    ctx.lineTo(k.x - 8, ay - 2);
    ctx.lineTo(k.x + 8, ay - 2);
    ctx.closePath();
    ctx.fill();
  }

  /** Slow-motion look: cinema bars and a dark red tint. */
  private drawDeathCam(world: World) {
    const { ctx } = this;
    const u = Math.min(1, world.deathT / 0.06);
    ctx.fillStyle = `rgba(90,0,20,${0.22 * u})`;
    ctx.fillRect(0, 0, this.w, this.h);
    const bar = Math.round(this.h * 0.09 * u);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, this.w, bar);
    ctx.fillRect(0, this.h - bar, this.w, bar);
  }

  /** Draws a melee weapon held at (x, y), pointing along angle `a`. */
  private drawHeld(id: WeaponId, x: number, y: number, a: number, face: number) {
    const { ctx } = this;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const at = (d: number, side = 0) => [x + c * d - sn * side, y + sn * d + c * side] as const;
    const line = (d0: number, d1: number, color: string, width: number, side = 0) => {
      const [x0, y0] = at(d0, side);
      const [x1, y1] = at(d1, side);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    };
    ctx.lineCap = 'round';
    switch (id) {
      case 'spear': {
        line(-8, 46, '#c8a36b', 3);
        const [tx, ty] = at(56);
        const [l0, l1] = at(44, 5);
        const [r0, r1] = at(44, -5);
        ctx.fillStyle = WEAPONS.spear.color;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(l0, l1);
        ctx.lineTo(r0, r1);
        ctx.fill();
        break;
      }
      case 'daggers':
        line(6, 22, WEAPONS.daggers.color, 3, 4);
        line(6, 22, WEAPONS.daggers.color, 3, -4);
        line(2, 7, '#8a6a4a', 4, 4);
        line(2, 7, '#8a6a4a', 4, -4);
        break;
      case 'axe': {
        line(0, 36, '#a8743f', 4);
        // Axe head: a half-moon blade near the end, on the leading side.
        const [hx, hy] = at(30, face * 0);
        ctx.fillStyle = WEAPONS.axe.color;
        ctx.beginPath();
        ctx.arc(hx, hy, 11, a - Math.PI / 2 - 0.2, a + Math.PI / 2 + 0.2, face < 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#fff4e0';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        break;
      }
      case 'katana':
        line(0, 9, '#3a2a4a', 4.5);
        line(9, 10, '#ffd84d', 7);
        line(10, 48, '#f4f7ff', 2.5);
        break;
      case 'flail': {
        line(0, 14, '#a8743f', 4);
        const [bx, by] = at(28);
        ctx.strokeStyle = '#9aa4b2';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(...at(14));
        ctx.lineTo(bx, by);
        ctx.stroke();
        this.spikedBall(bx, by, 7);
        break;
      }
      case 'scythe': {
        line(-6, 46, '#6b4a2f', 3.5);
        const [ex, ey] = at(46);
        ctx.strokeStyle = WEAPONS.scythe.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(ex - sn * face * 12, ey + c * face * 12, 14, a - 0.3, a + Math.PI - 0.6, face < 0);
        ctx.stroke();
        break;
      }
      default:
        line(10, 40, WEAPONS.blade.color, 4);
        line(7, 10, '#ffd84d', 6);
    }
  }

  private spikedBall(x: number, y: number, r: number) {
    const { ctx } = this;
    ctx.fillStyle = '#c9d3e0';
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const a2 = a + Math.PI / 8;
      ctx.lineTo(x + Math.cos(a) * r * 1.6, y + Math.sin(a) * r * 1.6);
      ctx.lineTo(x + Math.cos(a2) * r, y + Math.sin(a2) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#7d8796';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.75, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Morning Star: chains from the fighter's hand to each whirling spiked ball. */
  private drawFlails(fighter: Fighter) {
    const f = fighter.flails;
    if (f.length === 0) return;
    const { ctx } = this;
    const p = fighter.player;
    const hx = p.x;
    const hy = p.y - 27;
    ctx.strokeStyle = 'rgba(170,180,195,0.9)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (let i = 0; i < f.length; i += 2) {
      ctx.moveTo(hx, hy);
      ctx.lineTo(f[i]!, f[i + 1]!);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < f.length; i += 2) this.spikedBall(f[i]!, f[i + 1]!, 10);
  }

  /** Tsunami: a wall of water rolling across the field, foam on its crest. */
  private drawWaves(world: World, time: number, hi: boolean) {
    const { ctx } = this;
    for (const w of world.waves) {
      const fx = w.x + w.dx * w.rolled;
      const fy = w.y + w.dy * w.rolled;
      const fade = Math.min(1, (w.distance - w.rolled) / 250, w.rolled / 120);
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(Math.atan2(w.dy, w.dx));
      ctx.globalAlpha = fade;
      const hw = w.halfWidth;
      const g = ctx.createLinearGradient(-260, 0, 10, 0);
      g.addColorStop(0, 'rgba(10,60,140,0)');
      g.addColorStop(0.6, 'rgba(20,110,210,0.55)');
      g.addColorStop(1, 'rgba(120,220,255,0.9)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-260, -hw);
      const steps = hi ? 40 : 16;
      for (let k = 0; k <= steps; k++) {
        const y = -hw + (k / steps) * hw * 2;
        ctx.lineTo(Math.sin(y * 0.03 + time * 6) * 14, y);
      }
      ctx.lineTo(-260, hw);
      ctx.closePath();
      ctx.fill();
      // Foam crest.
      ctx.strokeStyle = 'rgba(240,252,255,0.95)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let k = 0; k <= steps; k++) {
        const y = -hw + (k / steps) * hw * 2;
        const x = Math.sin(y * 0.03 + time * 6) * 14 + 4;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Warnings for incoming instant kills: a nuke's target and a void cut's line. */
  private drawStrikes(world: World, time: number) {
    const { ctx } = this;
    for (const k of world.strikes) {
      const u = 1 - k.t / k.max;
      if (k.kind === 'nuke') {
        const pulse = 0.5 + 0.5 * Math.sin(time * 18);
        ctx.strokeStyle = `rgba(255,60,60,${0.5 + 0.4 * pulse})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([14, 10]);
        ctx.beginPath();
        ctx.ellipse(k.x, k.y, k.size, k.size * 0.6, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(255,60,60,${0.08 + 0.12 * u})`;
        ctx.fill();
        // Radiation sign on the ground.
        ctx.fillStyle = `rgba(255,225,77,${0.5 + 0.4 * pulse})`;
        for (let j = 0; j < 3; j++) {
          const a = -Math.PI / 2 + (j * Math.PI * 2) / 3;
          ctx.beginPath();
          ctx.moveTo(k.x, k.y);
          ctx.ellipse(k.x, k.y, 46, 28, 0, a - 0.5, a + 0.5);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.ellipse(k.x, k.y, 12, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        // The bomb falling in.
        const by = k.y - 600 * (1 - u) - 20;
        ctx.fillStyle = '#d9dee6';
        ctx.beginPath();
        ctx.ellipse(k.x, by, 9, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff3b3b';
        ctx.fillRect(k.x - 9, by - 24, 18, 6);
      } else {
        const ux = Math.cos(k.angle);
        const uy = Math.sin(k.angle);
        const half = k.length / 2;
        ctx.strokeStyle = `rgba(200,140,255,${0.3 + 0.6 * u})`;
        ctx.lineWidth = 1 + u * 3;
        ctx.beginPath();
        ctx.moveTo(k.x - ux * half, k.y - uy * half);
        ctx.lineTo(k.x + ux * half, k.y + uy * half);
        ctx.stroke();
      }
    }
  }

  // ── Weapons and effects ────────────────────────────────────────────────────

  /** Frozen enemies sit in a block of ice; stunned ones have stars circling their heads. */
  private drawStatus(world: World, l: number, t: number, r: number, b: number, time: number) {
    const { ctx } = this;
    ctx.beginPath();
    let ice = false;
    for (let i = 0; i < world.enemyCount; i++) {
      const e = world.enemies[i]!;
      if (e.dead || e.stun <= 0 || !e.frozen) continue;
      if (e.x < l || e.x > r || e.y < t || e.y > b) continue;
      const s = e.scale;
      ctx.roundRect(e.x - 15 * s, e.y - 48 * s, 30 * s, 50 * s, 6 * s);
      ice = true;
    }
    if (ice) {
      ctx.fillStyle = 'rgba(150,225,255,0.32)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(220,248,255,0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = '#ffe36b';
    ctx.beginPath();
    for (let i = 0; i < world.enemyCount; i++) {
      const e = world.enemies[i]!;
      if (e.dead || e.stun <= 0 || e.frozen) continue;
      if (e.x < l || e.x > r || e.y < t || e.y > b) continue;
      const s = e.scale;
      for (let k = 0; k < 3; k++) {
        const a = time * 6 + (k * Math.PI * 2) / 3;
        const sx = e.x + Math.cos(a) * 11 * s;
        const sy = e.y - 50 * s + Math.sin(a) * 3.5 * s;
        ctx.moveTo(sx + 3, sy);
        ctx.arc(sx, sy, 3, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  /** Prism Beam: rainbow lasers turning around the player. */
  private drawBeams(f: Fighter, time: number, hi: boolean) {
    if (f.beams.length === 0) return;
    const { ctx } = this;
    const p = f.player;
    const cx = p.x;
    const cy = p.y - 16;
    const len = f.beamLength;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';
    f.beams.forEach((a, k) => {
      const ex = cx + Math.cos(a) * len;
      const ey = cy + Math.sin(a) * len;
      const hue = (time * 140 + k * 70) % 360;
      const g = ctx.createLinearGradient(cx, cy, ex, ey);
      g.addColorStop(0, `hsla(${hue},100%,70%,0.95)`);
      g.addColorStop(0.5, `hsla(${(hue + 60) % 360},100%,65%,0.8)`);
      g.addColorStop(1, `hsla(${(hue + 120) % 360},100%,60%,0)`);
      if (hi) {
        ctx.strokeStyle = g;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 22;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = g;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + (ex - cx) * 0.8, cy + (ey - cy) * 0.8);
      ctx.stroke();
    });
    // The prism itself: a small spinning crystal at the player's chest.
    ctx.globalCompositeOperation = 'source-over';
    ctx.translate(cx, cy);
    ctx.rotate(time * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(7, 0);
    ctx.lineTo(0, 8);
    ctx.lineTo(-7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /** Meteor Storm: each meteor streaks down from the sky toward its marked spot. */
  private drawMeteors(world: World, hi: boolean) {
    const { ctx } = this;
    for (const m of world.meteors) {
      const u = 1 - m.t / m.max;
      const mx = m.x + 160 * (1 - u);
      const my = m.y - 520 * (1 - u) - 10;
      const g = this.glow('#ff7a2e');
      ctx.drawImage(g, mx - 34, my - 34, 68, 68);
      if (hi) {
        ctx.strokeStyle = 'rgba(255,170,80,0.45)';
        ctx.lineWidth = 12;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(mx + 70, my - 220);
        ctx.lineTo(mx, my);
        ctx.stroke();
      }
      ctx.fillStyle = '#fff1c2';
      ctx.beginPath();
      ctx.arc(mx, my, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawAuraAndVortices(world: World, time: number) {
    for (const f of world.fighters) this.drawWarp(f, time);
    this.drawGroundEffects(world, time);
    for (const f of world.fighters) this.drawAura(f, time);
    this.drawVortices(world, time);
  }

  /** Time Warp: a slow golden clock face around the player. */
  private drawWarp(f: Fighter, time: number) {
    const { ctx } = this;
    const p = f.player;
    if (f.warpRadius > 0) {
      const r = f.warpRadius;
      const cy = p.y - 10;
      const g = ctx.createRadialGradient(p.x, cy, r * 0.3, p.x, cy, r);
      g.addColorStop(0, 'rgba(255,216,77,0)');
      g.addColorStop(0.85, 'rgba(255,216,77,0.08)');
      g.addColorStop(1, 'rgba(255,216,77,0.16)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(p.x, cy, r, r * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,224,120,0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        ctx.moveTo(p.x + c * r * 0.9, cy + sn * r * 0.8 * 0.9);
        ctx.lineTo(p.x + c * r, cy + sn * r * 0.8);
      }
      ctx.stroke();
      // Clock hands, turning slowly.
      ctx.strokeStyle = 'rgba(255,224,120,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (const [speed, len] of [
        [0.5, 0.75],
        [0.06, 0.5],
      ] as const) {
        const a = time * speed - Math.PI / 2;
        ctx.moveTo(p.x, cy);
        ctx.lineTo(p.x + Math.cos(a) * r * len, cy + Math.sin(a) * r * 0.8 * len);
      }
      ctx.stroke();
    }
  }

  /** Burning ground, poison clouds, land mines and where meteors will land. */
  private drawGroundEffects(world: World, time: number) {
    const { ctx } = this;
    for (const b of world.burns) {
      const fade = Math.min(1, b.life / 0.5);
      const flick = 0.85 + Math.sin(time * 13 + b.x) * 0.15;
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.radius);
      if (b.slow > 0) {
        // A poison cloud.
        g.addColorStop(0, hexA(b.color, 0.42 * fade * flick));
        g.addColorStop(0.65, hexA(b.color, 0.24 * fade));
        g.addColorStop(1, hexA(b.color, 0));
      } else {
        g.addColorStop(0, `rgba(255,200,90,${0.45 * fade * flick})`);
        g.addColorStop(0.6, `rgba(255,90,30,${0.3 * fade})`);
        g.addColorStop(1, 'rgba(255,60,20,0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, b.radius, b.radius * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const m of world.mines) {
      // A land mine: a dark disc with a light that blinks once armed.
      ctx.fillStyle = '#2b2b30';
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, 10, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff9a3d';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const on = m.arm <= 0 && Math.floor(time * 4 + m.x) % 2 === 0;
      ctx.fillStyle = on ? '#ff3b3b' : '#6b2222';
      ctx.beginPath();
      ctx.arc(m.x, m.y - 2, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const m of world.meteors) {
      // Where the meteor will land: a red target that tightens as it falls.
      const u = 1 - m.t / m.max;
      ctx.strokeStyle = `rgba(255,90,50,${0.35 + 0.5 * u})`;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, m.radius, m.radius * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(255,90,50,${0.12 + 0.18 * u})`;
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, m.radius * u, m.radius * 0.6 * u, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawAura(f: Fighter, time: number) {
    const { ctx } = this;
    const p = f.player;
    if (f.auraRadius > 0) {
      const r = f.auraRadius;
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
  }

  private drawVortices(world: World, time: number) {
    const { ctx } = this;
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

  private drawOrbs(f: Fighter, hi: boolean) {
    const { ctx } = this;
    const g = this.glow('#d38bff');
    for (let i = 0; i < f.orbs.length; i += 2) {
      const x = f.orbs[i]!;
      const y = f.orbs[i + 1]!;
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
        case 'phantom': {
          // A ghostly sword, point first.
          if (hi) {
            const g = this.glow(p.color);
            ctx.drawImage(g, p.x - ux * 12 - 22, p.y - uy * 12 - 22, 44, 44);
          }
          ctx.strokeStyle = 'rgba(235,230,255,0.95)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * 22, p.y - uy * 22);
          ctx.lineTo(p.x + ux * 8, p.y + uy * 8);
          ctx.stroke();
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * 16 - uy * 7, p.y - uy * 16 + ux * 7);
          ctx.lineTo(p.x - ux * 16 + uy * 7, p.y - uy * 16 - ux * 7);
          ctx.moveTo(p.x - ux * 16, p.y - uy * 16);
          ctx.lineTo(p.x - ux * 26, p.y - uy * 26);
          ctx.stroke();
          break;
        }
        case 'glaive': {
          // A four-bladed glaive, spinning.
          if (hi) {
            const g = this.glow(p.color);
            ctx.drawImage(g, p.x - 26, p.y - 26, 52, 52);
          }
          const spin = p.life * 22;
          ctx.fillStyle = '#e9fff7';
          ctx.beginPath();
          for (let k = 0; k < 4; k++) {
            const a = spin + (k * Math.PI) / 2;
            ctx.moveTo(p.x + Math.cos(a) * 4, p.y + Math.sin(a) * 4);
            ctx.lineTo(p.x + Math.cos(a + 0.35) * 16, p.y + Math.sin(a + 0.35) * 16);
            ctx.lineTo(p.x + Math.cos(a + 1.1) * 6, p.y + Math.sin(a + 1.1) * 6);
          }
          ctx.fill();
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'shot': {
          // An enemy rifle round: a hot tracer.
          if (hi) {
            const g = this.glow('#ffb347');
            ctx.drawImage(g, p.x - 12, p.y - 12, 24, 24);
          }
          ctx.strokeStyle = '#fff3c4';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * 14, p.y - uy * 14);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          break;
        }
        case 'shell': {
          const g = this.glow('#ff8a3d');
          ctx.drawImage(g, p.x - 22, p.y - 22, 44, 44);
          ctx.fillStyle = '#3a3a3a';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffd27a';
          ctx.beginPath();
          ctx.arc(p.x - 2, p.y - 2, 2.5, 0, Math.PI * 2);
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
        case 'breath': {
          // A cone of dragon fire, flaring out then fading.
          const half = f.points[0] ?? 0.5;
          const reach = f.radius * (0.55 + 0.45 * Math.min(1, u * 3));
          const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, reach);
          g.addColorStop(0, `rgba(255,250,210,${0.9 * (1 - u)})`);
          g.addColorStop(0.35, `rgba(255,170,60,${0.75 * (1 - u)})`);
          g.addColorStop(0.8, `rgba(255,70,20,${0.45 * (1 - u)})`);
          g.addColorStop(1, 'rgba(200,30,10,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.arc(f.x, f.y, reach, f.angle - half, f.angle + half);
          ctx.closePath();
          ctx.fill();
          break;
        }
        case 'splash': {
          // A flask shattering: a green ring and droplets.
          ctx.globalAlpha = 1 - u;
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 4 * (1 - u) + 1;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, f.radius * u, f.radius * 0.6 * u, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = f.color;
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            const r = f.radius * 0.7 * u;
            ctx.beginPath();
            ctx.arc(
              f.x + Math.cos(a) * r,
              f.y + Math.sin(a) * r * 0.6 - 30 * Math.sin(u * Math.PI),
              3.5,
              0,
              Math.PI * 2,
            );
            ctx.fill();
          }
          ctx.globalAlpha = 1;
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
        case 'cleave': {
          // A heavy, wide axe arc with sparks thrown off its edge.
          const span = 1.65;
          const a0 = f.angle - span;
          const a1 = f.angle - span + span * 2 * Math.min(1, u * 2.2);
          ctx.globalAlpha = 1 - u;
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 16 * (1 - u) + 3;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, f.radius * 0.8, f.radius * 0.66, 0, a0, a1);
          ctx.stroke();
          ctx.strokeStyle = '#fff4e0';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, f.radius * 0.9, f.radius * 0.74, 0, a0, a1);
          ctx.stroke();
          break;
        }
        case 'iai': {
          // Katana draw-cut: a razor line that flashes across, then a pink afterglow.
          const ux = Math.cos(f.angle);
          const uy = Math.sin(f.angle);
          const len = f.radius * Math.min(1, u * 5);
          ctx.globalAlpha = 1 - u;
          if (hi) {
            ctx.strokeStyle = f.color;
            ctx.lineWidth = 10;
            ctx.globalAlpha = (1 - u) * 0.4;
            ctx.beginPath();
            ctx.moveTo(f.x, f.y);
            ctx.lineTo(f.x + ux * len, f.y + uy * len);
            ctx.stroke();
            ctx.globalAlpha = 1 - u;
          }
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5 * (1 - u) + 0.5;
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.x + ux * len, f.y + uy * len);
          ctx.stroke();
          break;
        }
        case 'reap': {
          // Reaper's scythe: a ghostly crescent sweeping all the way round.
          const sweep = Math.PI * 2 * Math.min(1, u * 1.8);
          const a0 = f.angle + sweep - 1.2;
          ctx.globalAlpha = 1 - u;
          ctx.fillStyle = f.color;
          ctx.globalAlpha = (1 - u) * 0.35;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, f.radius, f.radius * 0.78, 0, a0, f.angle + sweep);
          ctx.ellipse(f.x, f.y, f.radius * 0.7, f.radius * 0.55, 0, f.angle + sweep, a0, true);
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = 1 - u;
          ctx.strokeStyle = '#eaffd6';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, f.radius, f.radius * 0.78, 0, a0, f.angle + sweep);
          ctx.stroke();
          break;
        }
        case 'nuke': {
          // A flash and fireball, a shock ring racing out, and a mushroom cloud rising.
          const r = f.radius;
          const grow = Math.min(1, u * 3);
          const fade = 1 - u;
          ctx.globalAlpha = fade * fade;
          ctx.drawImage(this.glow('#ffb347'), f.x - r * 1.1, f.y - r * 1.1, r * 2.2, r * 2.2);
          ctx.globalAlpha = fade;
          ctx.strokeStyle = '#fff6d0';
          ctx.lineWidth = 8 * fade + 2;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, r * (0.3 + u * 1.1), r * (0.3 + u * 1.1) * 0.6, 0, 0, Math.PI * 2);
          ctx.stroke();
          // Stem: wide at the ground, narrowing up to the cap.
          const rise = r * (0.25 + 0.75 * Math.sqrt(u));
          const capY = f.y - rise;
          const stem = ctx.createLinearGradient(0, f.y, 0, capY);
          stem.addColorStop(0, `rgba(255,120,40,${0.85 * fade})`);
          stem.addColorStop(1, `rgba(255,200,110,${0.9 * fade})`);
          ctx.fillStyle = stem;
          ctx.beginPath();
          ctx.moveTo(f.x - r * 0.2, f.y);
          ctx.quadraticCurveTo(f.x - r * 0.05, f.y - rise * 0.5, f.x - r * 0.08, capY);
          ctx.lineTo(f.x + r * 0.08, capY);
          ctx.quadraticCurveTo(f.x + r * 0.05, f.y - rise * 0.5, f.x + r * 0.2, f.y);
          ctx.closePath();
          ctx.fill();
          // Cap: a billowing cluster of fire clouds.
          const cap = ctx.createRadialGradient(f.x, capY, 0, f.x, capY, r * 0.5 * grow + 1);
          cap.addColorStop(0, `rgba(255,250,210,${fade})`);
          cap.addColorStop(0.45, `rgba(255,170,60,${0.95 * fade})`);
          cap.addColorStop(1, `rgba(150,40,20,${0.85 * fade})`);
          ctx.fillStyle = cap;
          ctx.beginPath();
          for (let k = 0; k < 7; k++) {
            const a = Math.PI + (k / 6) * Math.PI;
            const cx = f.x + Math.cos(a) * r * 0.3 * grow;
            const cy = capY + Math.sin(a) * r * 0.12 * grow;
            const cr = r * (0.14 + ((k * 3) % 4) * 0.02) * grow + 1;
            ctx.moveTo(cx + cr, cy);
            ctx.arc(cx, cy, cr, 0, Math.PI * 2);
          }
          ctx.ellipse(
            f.x,
            capY + r * 0.04 * grow,
            r * 0.42 * grow + 1,
            r * 0.13 * grow + 1,
            0,
            0,
            Math.PI * 2,
          );
          ctx.fill();
          break;
        }
        case 'voidcut': {
          // Reality split along the line: a black rift edged in violet, opening then closing.
          const ux = Math.cos(f.angle);
          const uy = Math.sin(f.angle);
          const width = (f.points[0] ?? 50) * Math.sin(Math.PI * Math.min(1, u * 1.3));
          const ex = f.x + ux * f.radius;
          const ey = f.y + uy * f.radius;
          ctx.globalAlpha = 1;
          ctx.strokeStyle = f.color;
          ctx.lineWidth = width + 10;
          ctx.globalAlpha = 0.6 * (1 - u);
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          ctx.globalAlpha = 1 - u * 0.5;
          ctx.strokeStyle = '#05000c';
          ctx.lineWidth = Math.max(1, width);
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.globalAlpha = 1 - u;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          break;
        }
        case 'quake': {
          // A shockwave with cracks running out from the impact.
          const r = f.radius * (0.2 + 0.8 * Math.sqrt(u));
          ctx.globalAlpha = (1 - u) * 0.25;
          ctx.fillStyle = f.color;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, r, r * 0.6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1 - u;
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 6 * (1 - u) + 2;
          ctx.stroke();
          ctx.strokeStyle = '#c9a26b';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          for (let k = 0; k < 9; k++) {
            const a = f.angle + (k / 9) * Math.PI * 2;
            const len = f.radius * (0.55 + ((k * 37) % 10) / 22);
            const bend = a + (((k * 53) % 7) - 3) * 0.06;
            ctx.moveTo(f.x + Math.cos(a) * 14, f.y + Math.sin(a) * 8);
            ctx.lineTo(f.x + Math.cos(bend) * len * 0.5, f.y + Math.sin(bend) * len * 0.3);
            ctx.lineTo(f.x + Math.cos(a) * len, f.y + Math.sin(a) * len * 0.6);
          }
          ctx.stroke();
          break;
        }
        case 'ice': {
          // Ice crystals bursting up out of the ground.
          const grow = Math.min(1, u * 4);
          ctx.globalAlpha = 1 - u * u;
          ctx.fillStyle = 'rgba(160,230,255,0.25)';
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, f.radius, f.radius * 0.6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(210,245,255,0.8)';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          for (let k = 0; k < 10; k++) {
            const a = f.angle + (k / 10) * Math.PI * 2;
            const d = f.radius * (0.35 + ((k * 29) % 10) / 16);
            const bx = f.x + Math.cos(a) * d;
            const by = f.y + Math.sin(a) * d * 0.6;
            const h = (22 + ((k * 17) % 18)) * grow;
            ctx.beginPath();
            ctx.moveTo(bx - 6, by);
            ctx.lineTo(bx, by - h);
            ctx.lineTo(bx + 6, by);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
          break;
        }
        case 'magnet': {
          // Magnet Pulse: red and blue rings closing in on the fighter, and a horseshoe
          // magnet popping up over his head. It follows him while it plays.
          const { x, y } = (world.fighters[f.points[0] ?? 0] ?? world.fighters[0]!).player;
          for (let k = 0; k < 3; k++) {
            const v = u * 1.5 - k * 0.25;
            if (v <= 0 || v >= 1) continue;
            const r = f.radius * (1 - v);
            ctx.globalAlpha = 0.75 * Math.sin(v * Math.PI);
            ctx.strokeStyle = k % 2 ? '#5fb4ff' : f.color;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(x, y - 14, r, r * 0.75, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          const my = y - 66 - 8 * Math.min(1, u * 4);
          ctx.globalAlpha = Math.min(1, (1 - u) * 3);
          ctx.lineCap = 'butt';
          ctx.lineWidth = 6;
          ctx.strokeStyle = '#ff3b4e';
          ctx.beginPath();
          ctx.moveTo(x - 8, my + 7);
          ctx.lineTo(x - 8, my);
          ctx.arc(x, my, 8, Math.PI, 0);
          ctx.lineTo(x + 8, my + 7);
          ctx.stroke();
          ctx.strokeStyle = '#eef4fb';
          ctx.beginPath();
          ctx.moveTo(x - 8, my + 7);
          ctx.lineTo(x - 8, my + 13);
          ctx.moveTo(x + 8, my + 7);
          ctx.lineTo(x + 8, my + 13);
          ctx.stroke();
          ctx.lineCap = 'round';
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
      const text = t.label || String(t.value);
      ctx.font =
        t.crit || t.label ? '900 16px system-ui, sans-serif' : '800 14px system-ui, sans-serif';
      if (t.crit && !t.label) ctx.font = '900 20px system-ui, sans-serif';
      if (t.crit && t.label) ctx.font = '900 30px system-ui, sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000000';
      ctx.strokeText(text, t.x, t.y);
      ctx.fillStyle = t.label ? t.color : t.crit ? '#ffd84d' : '#ffffff';
      ctx.fillText(text, t.x, t.y);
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
    for (const f of world.fighters)
      if (f.down)
        targets.push({ x: f.player.x, y: f.player.y, color: PLAYER_COLORS[f.index] ?? '#fff' });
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

/** A costume colour; 'rainbow' cycles through every hue over time. */
function paint(color: string, time: number, offset: number): string {
  return color === 'rainbow' ? `hsl(${(time * 90 + offset) % 360},100%,72%)` : color;
}

/** The costume's hat, mask or crown on a head at (hx, hy). */
function drawHat(
  ctx: CanvasRenderingContext2D,
  look: CostumeDef,
  hx: number,
  hy: number,
  face: number,
  time: number,
  body: string,
  accent: string,
) {
  const eye = () => {
    ctx.fillStyle = '#1a0f3d';
    ctx.fillRect(hx + face * 3 - 1, hy - 1, 2.2, 3);
  };
  switch (look.hat) {
    case 'bandana':
      ctx.fillStyle = accent;
      ctx.fillRect(hx - 7, hy - 4, 14, 3);
      eye();
      break;
    case 'ninja':
      // A dark hood with a slit for the eyes.
      ctx.fillStyle = '#1d1d26';
      ctx.beginPath();
      ctx.arc(hx, hy, 7.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = body;
      ctx.fillRect(hx - 6 + face * 1.5, hy - 2.2, 11, 3.4);
      ctx.fillStyle = accent;
      ctx.fillRect(hx - 7.5, hy - 5.5, 15, 2.4);
      eye();
      break;
    case 'cowboy':
      eye();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.ellipse(hx, hy - 5.5, 14, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(hx - 6.5, hy - 5);
      ctx.lineTo(hx - 5.5, hy - 14);
      ctx.quadraticCurveTo(hx, hy - 11, hx + 5.5, hy - 14);
      ctx.lineTo(hx + 6.5, hy - 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#3a2210';
      ctx.fillRect(hx - 6.5, hy - 8, 13, 2);
      break;
    case 'pirate':
      // Eyepatch, then a black tricorn with a white skull.
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(hx - 7, hy - 4);
      ctx.lineTo(hx + 7, hy + 1);
      ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.beginPath();
      ctx.arc(hx + face * 3, hy, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(hx - 13, hy - 4);
      ctx.quadraticCurveTo(hx - 8, hy - 9, hx - 6, hy - 14);
      ctx.quadraticCurveTo(hx, hy - 17, hx + 6, hy - 14);
      ctx.quadraticCurveTo(hx + 8, hy - 9, hx + 13, hy - 4);
      ctx.quadraticCurveTo(hx, hy - 8, hx - 13, hy - 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(hx, hy - 10, 1.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'kasa':
      eye();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(hx - 14, hy - 2);
      ctx.lineTo(hx, hy - 12);
      ctx.lineTo(hx + 14, hy - 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#8a6a2a';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      break;
    case 'helmet': {
      // A dome with a visor slit, and a plume streaming back.
      const wave = Math.sin(time * 10) * 2;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(hx, hy - 8);
      ctx.quadraticCurveTo(hx - face * 6, hy - 17, hx - face * 15, hy - 11 + wave);
      ctx.stroke();
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(hx, hy, 8.2, Math.PI, 0);
      ctx.lineTo(hx + 8.2, hy + 4);
      ctx.lineTo(hx - 8.2, hy + 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#1a1f2e';
      ctx.fillRect(hx - 1 + face * 1, hy - 1.5, 8 * face, 2.2);
      break;
    }
    case 'wizard': {
      eye();
      const tip = Math.sin(time * 3) * 2;
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(hx - 10, hy - 4);
      ctx.quadraticCurveTo(hx - face * 2, hy - 14, hx - face * (8 + tip), hy - 27);
      ctx.quadraticCurveTo(hx + face * 3, hy - 14, hx + 10, hy - 4);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(hx, hy - 4, 13, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe14d';
      for (const [sx, sy] of [
        [-3, -9],
        [2, -14],
        [-1, -19],
      ] as const) {
        ctx.beginPath();
        ctx.arc(hx + sx * face, hy + sy, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'visor':
      // A glowing band across the eyes and a little antenna.
      ctx.fillStyle = look.glow;
      ctx.shadowColor = look.glow;
      ctx.shadowBlur = 8;
      ctx.fillRect(hx - 7.5, hy - 3, 15, 4);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = body;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(hx - face * 3, hy - 6);
      ctx.lineTo(hx - face * 6, hy - 14);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(hx - face * 6, hy - 14, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'horns':
      eye();
      ctx.fillStyle = accent;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(hx + side * 3, hy - 5);
        ctx.quadraticCurveTo(hx + side * 9, hy - 9, hx + side * 8, hy - 16);
        ctx.quadraticCurveTo(hx + side * 6, hy - 9, hx + side * 6.5, hy - 3.5);
        ctx.closePath();
        ctx.fill();
      }
      break;
    case 'halo':
      eye();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.shadowColor = accent;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.ellipse(hx, hy - 13 + Math.sin(time * 3) * 1.2, 8, 2.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      break;
    case 'fire':
      // Hair of flickering flames.
      for (let k = 0; k < 5; k++) {
        const fx = hx + (k - 2) * 3.2;
        const h = 9 + Math.sin(time * 18 + k * 1.7) * 3 + (k === 2 ? 4 : 0);
        ctx.fillStyle = k % 2 ? '#ff5a1a' : '#ffb347';
        ctx.beginPath();
        ctx.moveTo(fx - 3, hy - 4);
        ctx.quadraticCurveTo(fx - 2, hy - 4 - h * 0.6, fx - face * 2, hy - 4 - h);
        ctx.quadraticCurveTo(fx + 2, hy - 4 - h * 0.5, fx + 3, hy - 4);
        ctx.closePath();
        ctx.fill();
      }
      eye();
      break;
    case 'crown':
      eye();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(hx - 7.5, hy - 5);
      ctx.lineTo(hx - 8, hy - 14);
      ctx.lineTo(hx - 4, hy - 9);
      ctx.lineTo(hx, hy - 16);
      ctx.lineTo(hx + 4, hy - 9);
      ctx.lineTo(hx + 8, hy - 14);
      ctx.lineTo(hx + 7.5, hy - 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff2d55';
      ctx.beginPath();
      ctx.arc(hx, hy - 8, 1.6, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 === 0 ? r : r * 0.45;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

// ── Pre-painted art ──────────────────────────────────────────────────────────

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function enemyColor(kind: EnemyKind) {
  return ENEMIES[kind].color;
}
