import {
  FOES,
  mission,
  missionCredits,
  missionDamage,
  missionHp,
  modeDef,
  type FoeDef,
  type FoeKind,
  type Loadout,
  type Mission,
  type Mode,
  type ModeDef,
  type Point,
  type Step,
} from './content';
import { AREA, CARRIER, World } from './world';

/**
 * Jet Ace without pictures: flying, fighting and landing, in fixed steps. +z is north (the
 * carrier's bow), +x is east and +y is up. A yaw of 0 looks north and grows to the right.
 */

export const STEP = 1 / 60;
export const MAX_FOES = 14;
export const MAX_SHOTS = 220;
export const MAX_MISSILES = 40;
export const MAX_FLARES = 32;

const GUN_SPEED = 460;
const GUN_GAP = 0.07;
const GUN_RANGE = 470;
/** The gun helps itself to targets this close to the middle of the sights, in radians. */
const GUN_CONE = 0.1;
const LOCK_CONE = 0.44;
const FOE_SHOT = 300;
export const RING_RADIUS = 17;
/** How high the wheels hold the jet above the deck. */
const GEAR = 1.75;
/** Too fast to catch a wire above this. */
const LANDING_SPEED = 80;

export type JetState = 'deck' | 'launching' | 'flying' | 'landed' | 'won' | 'dead' | 'lost';
export type Grade = 'perfect' | 'good' | 'safe' | 'auto';

export interface Body {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Right wing down is positive. */
  roll: number;
  speed: number;
}

export interface Pilot extends Body {
  yawRate: number;
  pitchRate: number;
  hp: number;
  missiles: number;
  missileT: number;
  flares: number;
  flareT: number;
  gunCd: number;
  /** Seconds left of the red flash after a hit. */
  hurt: number;
  /** Seconds left in which touching something doesn't hurt again. */
  safe: number;
}

export interface Foe extends Body {
  id: number;
  kind: FoeKind;
  def: FoeDef;
  hp: number;
  maxHp: number;
  state: 'attack' | 'circle' | 'evade' | 'extend' | 'still' | 'falling';
  /** Time left in this state. */
  t: number;
  /** Its own random number, for wobbling and circling out of step with the others. */
  seed: number;
  gunCd: number;
  burst: number;
  missileCd: number;
  evadeCd: number;
  flareCd: number;
  /** How long the player has been aiming at it. */
  hunted: number;
  wantYaw: number;
  wantPitch: number;
  hurt: number;
}

export interface Shot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  damage: number;
  mine: boolean;
  /** Who fired it, for telling the player what shot them down. */
  by: FoeKind | null;
}

export interface Missile {
  x: number;
  y: number;
  z: number;
  /** Direction of flight, of length 1. */
  dx: number;
  dy: number;
  dz: number;
  speed: number;
  turn: number;
  damage: number;
  blast: number;
  surface: number;
  life: number;
  mine: boolean;
  /** Which enemy, or which flare, it is after. A missile at the player has neither. */
  foe: number;
  flare: Flare | null;
  /** Lost sight of the player and just flies on. */
  lost: boolean;
}

export interface Flare {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

export interface Blast {
  x: number;
  y: number;
  z: number;
  size: number;
  kind: 'fire' | 'splash' | 'spark' | 'dust';
}

export interface Input {
  /** -1 left to 1 right. */
  turn: number;
  /** -1 down to 1 up. */
  climb: number;
  boost: boolean;
  brake: boolean;
  fire: boolean;
  autoGun: boolean;
}

export interface Setup {
  seed: number;
  mission: number;
  mode: Mode;
  loadout: Loadout;
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const wrap = (a: number) => {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
};

export function forward(b: { yaw: number; pitch: number }): [number, number, number] {
  const c = Math.cos(b.pitch);
  return [Math.sin(b.yaw) * c, Math.sin(b.pitch), Math.cos(b.yaw) * c];
}

/** Which way to turn to face a point. */
export function bearing(b: Body, x: number, y: number, z: number) {
  const dx = x - b.x;
  const dy = y - b.y;
  const dz = z - b.z;
  const flat = Math.hypot(dx, dz);
  return {
    yaw: Math.atan2(dx, dz),
    pitch: Math.atan2(dy, flat),
    dist: Math.hypot(flat, dy),
  };
}

/** Angle between where a body points and a point in space. */
export function angleTo(b: Body, x: number, y: number, z: number): number {
  const [fx, fy, fz] = forward(b);
  const dx = x - b.x;
  const dy = y - b.y;
  const dz = z - b.z;
  const d = Math.hypot(dx, dy, dz) || 1;
  return Math.acos(clamp((dx * fx + dy * fy + dz * fz) / d, -1, 1));
}

/** Stick positions that take the player's jet towards a point. */
export function stickTo(b: Body, x: number, y: number, z: number) {
  const to = bearing(b, x, y, z);
  return {
    turn: clamp(wrap(to.yaw - b.yaw) * 2.4, -1, 1),
    climb: clamp((to.pitch - b.pitch) * 2.8, -1, 1),
    dist: to.dist,
  };
}

/** The last part of the way home: a straight line down to the wires. */
const APPROACH = { z: -950, y: 150 };

/** Height of the way down at a distance behind the carrier. */
export function glideHeight(z: number): number {
  const t = clamp((CARRIER.wires - z) / (CARRIER.wires - APPROACH.z), 0, 1);
  return CARRIER.deckY + GEAR + t * (APPROACH.y - CARRIER.deckY - GEAR);
}

export class JetSim {
  readonly mission: Mission;
  readonly mode: ModeDef;
  readonly lo: Loadout;
  readonly world: World;
  readonly player: Pilot;
  readonly input: Input = {
    turn: 0,
    climb: 0,
    boost: false,
    brake: false,
    fire: false,
    autoGun: false,
  };
  readonly foes: Foe[] = [];
  readonly shots: Shot[] = [];
  readonly missiles: Missile[] = [];
  readonly flares: Flare[] = [];
  /** Explosions and splashes since the scene last looked; it empties the list. */
  readonly blasts: Blast[] = [];

  state: JetState = 'deck';
  stepIndex = 0;
  time = 0;
  credits = 0;
  bonus = 0;
  kills = 0;
  stars = 0;
  grade: Grade | null = null;
  /** What ended the flight, when it ended badly. */
  cause = '';
  carrierHp = 100;
  message = '';
  messageT = 0;
  /** The next ring to fly through. */
  ring = 0;
  ringsHit = 0;
  /** How many enemies this step started with. */
  groupSize = 0;
  /** The enemy the missile seeker looks at, and how far the lock has got (0..1). */
  target: Foe | null = null;
  lock = 0;
  /** The enemy in the gun sights, and where to aim. */
  aim: { foe: Foe; x: number; y: number; z: number; angle: number; dist: number } | null = null;
  firing = false;
  autoland = false;
  outside = false;
  /** Enemy radar sees the jet, because it flies too high. */
  seen = false;

  /** What credits are multiplied with: flights without an enemy pay the same in every mode. */
  readonly pay: number;

  private rng: number;
  private nextId = 1;
  private stateT = 0;
  private muzzle = 1;
  private seenT = 0;
  private approach = 0;

  constructor(setup: Setup) {
    this.rng = setup.seed >>> 0;
    this.mission = mission(setup.mission);
    this.mode = modeDef(setup.mode);
    this.lo = setup.loadout;
    const enemies = this.mission.steps.some(
      (s) => s.kind === 'fight' && s.foes.some(([kind]) => kind !== 'balloon'),
    );
    this.pay = (enemies ? this.mode.credits : 1) * this.lo.bounty;
    this.world = new World(this.mission.map);
    this.player = {
      x: 0,
      y: CARRIER.deckY + GEAR,
      z: CARRIER.start,
      yaw: 0,
      pitch: 0,
      roll: 0,
      speed: 0,
      yawRate: 0,
      pitchRate: 0,
      hp: this.lo.maxHp,
      missiles: this.lo.missileCap,
      missileT: 0,
      flares: this.lo.flareCap,
      flareT: 0,
      gunCd: 0,
      hurt: 0,
      safe: 0,
    };
  }

  // ── What the player can do ─────────────────────────────────────────────────

  /** Fires the catapult. */
  launch() {
    if (this.state !== 'deck') return;
    this.state = 'launching';
    this.stateT = 0;
  }

  fireMissile() {
    const p = this.player;
    if (this.state !== 'flying') return;
    if (p.missiles < 1) return this.say('Missiles are loading');
    if (!this.target || this.lock < 1) {
      return this.say(this.target ? 'Hold it in the box to lock on' : 'No target in front of you');
    }
    p.missiles--;
    const m = this.lo.missile;
    const others = this.foes
      .filter((f) => f !== this.target && this.lockable(f))
      .sort((a, b) => angleTo(p, a.x, a.y, a.z) - angleTo(p, b.x, b.y, b.z));
    const targets = [this.target, ...others];
    const [fx, fy, fz] = forward(p);
    for (let i = 0; i < m.salvo; i++) {
      const side = (i % 2 ? 1 : -1) * (1 + Math.floor(i / 2) * 0.6);
      const fan = m.salvo > 1 ? side * 0.16 : 0;
      this.addMissile({
        x: p.x + Math.cos(p.yaw) * side * 2.4 + fx * 3,
        y: p.y - 1 + fy * 3,
        z: p.z - Math.sin(p.yaw) * side * 2.4 + fz * 3,
        dx: fx + Math.cos(p.yaw) * fan,
        dy: fy + (m.salvo > 3 ? (this.rnd() - 0.4) * 0.35 : 0),
        dz: fz - Math.sin(p.yaw) * fan,
        speed: Math.max(p.speed + 25, m.speed * 0.6),
        turn: m.turn,
        damage: this.lo.missileDamage,
        blast: m.blast,
        surface: m.surface,
        life: 7,
        mine: true,
        foe: targets[i % targets.length]!.id,
      });
    }
  }

  /** Burning decoys: missiles go for them instead of the jet. */
  dropFlares() {
    const p = this.player;
    if (this.state !== 'flying') return;
    if (p.flares < 1) return this.say('Flares are loading');
    p.flares--;
    const [fx, , fz] = forward(p);
    const made: Flare[] = [];
    for (let i = 0; i < 8 && this.flares.length < MAX_FLARES; i++) {
      const side = i % 2 ? 1 : -1;
      const flare = {
        x: p.x - fx * 4,
        y: p.y - 1,
        z: p.z - fz * 4,
        vx: fx * p.speed * 0.45 + Math.cos(p.yaw) * side * (14 + i * 3),
        vy: 6 - i,
        vz: fz * p.speed * 0.45 - Math.sin(p.yaw) * side * (14 + i * 3),
        life: 2.6 + this.rnd() * 0.6,
      };
      this.flares.push(flare);
      made.push(flare);
    }
    for (const m of this.missiles) {
      if (m.mine || m.flare || Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z) > 650) continue;
      if (made.length && this.rnd() < this.mode.flare) m.flare = made[this.pick(made.length)]!;
    }
  }

  /** Hands the way home to the autopilot, for a smaller bonus. */
  toggleAutoland() {
    if (this.step.kind !== 'land' || this.state !== 'flying') return;
    this.autoland = !this.autoland;
    this.approach = 0;
    this.say(this.autoland ? 'Autopilot is landing the jet' : 'You have control');
  }

  // ── What the screen wants to know ──────────────────────────────────────────

  get step(): Step {
    return this.mission.steps[Math.min(this.stepIndex, this.mission.steps.length - 1)]!;
  }

  /** What is left of the group being fought. */
  get alive(): Foe[] {
    return this.foes.filter((f) => f.state !== 'falling');
  }

  /** The point to fly to next, if this step has one. */
  guide(): { x: number; y: number; z: number } | null {
    const s = this.step;
    if (this.state !== 'flying' && this.state !== 'launching') return null;
    if (s.kind === 'fly') return { x: s.to[0], y: s.to[1], z: s.to[2] };
    if (s.kind === 'rings') {
      const r = s.points[this.ring];
      return r ? { x: r[0], y: r[1], z: r[2] } : null;
    }
    if (s.kind === 'land') return this.homeward();
    return null;
  }

  /** Nearest enemy missile that is still after the player. */
  threat(): { missile: Missile; dist: number } | null {
    let best: { missile: Missile; dist: number } | null = null;
    const p = this.player;
    for (const m of this.missiles) {
      if (m.mine || m.flare || m.lost) continue;
      const dist = Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z);
      if (!best || dist < best.dist) best = { missile: m, dist };
    }
    return best;
  }

  /** The wheels are out: coming in to land. */
  get gear(): boolean {
    const p = this.player;
    if (this.state !== 'flying') return this.state !== 'dead' && this.state !== 'lost';
    return this.step.kind === 'land' && p.z > -1000 && p.z < 60 && Math.abs(p.x) < 160;
  }

  // ── One step of time ───────────────────────────────────────────────────────

  advanceTime(dt: number) {
    this.time += dt;
    this.stateT += dt;
    this.messageT = Math.max(0, this.messageT - dt);
    const p = this.player;
    p.hurt = Math.max(0, p.hurt - dt);
    p.safe = Math.max(0, p.safe - dt);
    this.firing = false;

    switch (this.state) {
      case 'deck':
        break;
      case 'launching':
        this.runCatapult(dt);
        break;
      case 'flying':
        this.fly(dt);
        break;
      case 'landed':
        this.rollOut(dt);
        break;
      case 'dead':
        this.fall(p, dt);
        break;
      case 'lost':
        this.glide(dt);
        break;
      default:
        break;
    }
    if (this.state === 'flying') {
      this.load(dt);
      this.seek(dt);
      this.shoot(dt);
    } else {
      this.target = null;
      this.lock = 0;
      this.aim = null;
    }
    this.moveFoes(dt);
    this.moveShots(dt);
    this.moveMissiles(dt);
    this.moveFlares(dt);
    if (this.state === 'flying') this.checkStep(dt);
  }

  // ── The player's jet ───────────────────────────────────────────────────────

  private runCatapult(dt: number) {
    const p = this.player;
    p.speed = Math.min(this.lo.speed * 1.08, p.speed + 72 * dt);
    p.z += p.speed * dt;
    if (p.z > CARRIER.bow + 2) {
      this.state = 'flying';
      p.pitch = 0.1;
      p.pitchRate = 0.25;
      p.safe = 1.5;
    }
  }

  private rollOut(dt: number) {
    const p = this.player;
    p.speed = Math.max(0, p.speed - 62 * dt);
    p.z += p.speed * dt;
    p.x += (clamp(p.x, -6, 6) - p.x) * Math.min(1, dt * 2);
    const ease = Math.min(1, dt * 6);
    p.y += (CARRIER.deckY + GEAR - p.y) * ease;
    p.pitch -= p.pitch * ease;
    p.roll -= p.roll * ease;
    p.yaw -= wrap(p.yaw) * ease;
    if (this.stateT > 2.4) this.state = 'won';
  }

  /** Straight on, after the carrier is gone. */
  private glide(dt: number) {
    const p = this.player;
    const ease = Math.min(1, dt * 1.5);
    p.pitch += ((p.y < 90 ? 0.25 : 0) - p.pitch) * ease;
    p.roll -= p.roll * ease;
    p.yawRate = p.pitchRate = 0;
    const [fx, fy, fz] = forward(p);
    p.x += fx * p.speed * dt;
    p.y = Math.max(p.y + fy * p.speed * dt, this.world.height(p.x, p.z) + 20);
    p.z += fz * p.speed * dt;
  }

  private fly(dt: number) {
    const p = this.player;
    const { lo, input } = this;
    let { turn, climb, boost, brake } = input;
    if (this.autoland && this.step.kind === 'land') {
      const auto = this.autopilot();
      ({ turn, climb } = auto);
      boost = false;
      brake = auto.brake;
    }

    // Leaving the area turns the jet around.
    const out = Math.hypot(p.x - AREA.x, p.z - AREA.z);
    this.outside = out > AREA.r;
    if (this.outside) {
      const back = stickTo(p, AREA.x, 160, AREA.z);
      const k = clamp((out - AREA.r) / 160, 0, 1);
      turn += (back.turn - turn) * k;
      if (this.messageT < 0.2) this.say('Turning back to the combat area');
    }

    // Beginners get help with pulling up in time.
    const help = this.mode.id === 'easy' ? 1 : this.mode.id === 'normal' ? 0.6 : 0;
    if (help > 0 && !this.gear) {
      const [fx, fy, fz] = forward(p);
      const s = p.speed * 1.15;
      const floor = Math.max(
        this.world.height(p.x + fx * s, p.z + fz * s),
        this.world.height(p.x + fx * s * 0.5, p.z + fz * s * 0.5),
      );
      const short = floor + 11 - (p.y + fy * s);
      if (short > 0) climb = Math.max(climb, help * clamp(short / 18, 0, 1));
    }

    // Slow jets turn tighter: that is what the brake is for.
    const grip = clamp(1.3 - 0.3 * (p.speed / lo.speed), 0.66, 1.16);
    p.yawRate += (turn * lo.turn * grip - p.yawRate) * Math.min(1, dt * 5.5);
    p.pitchRate += (climb * lo.turn * 0.82 * grip - p.pitchRate) * Math.min(1, dt * 5.5);
    p.yaw = wrap(p.yaw + p.yawRate * dt);
    p.pitch = clamp(p.pitch + p.pitchRate * dt, -1.15, 1.15);
    if (Math.abs(climb) < 0.05) p.pitch -= p.pitch * Math.min(1, dt * 0.55);
    if (p.y > AREA.ceiling) p.pitch = Math.min(p.pitch, (AREA.ceiling + 40 - p.y) * 0.02);
    const bank = clamp((p.yawRate / lo.turn) * 1.25, -1.3, 1.3);
    p.roll += (bank - p.roll) * Math.min(1, dt * 7);

    let want = boost ? lo.boost : brake ? lo.speed * 0.6 : lo.speed;
    if (this.gear && !boost) want = Math.min(want, 58);
    want -= Math.sin(p.pitch) * 14;
    p.speed += (want - p.speed) * Math.min(1, dt * (brake || this.gear ? 1.5 : 1.05));

    const [fx, fy, fz] = forward(p);
    const above = p.y;
    p.x += fx * p.speed * dt;
    p.y += fy * p.speed * dt;
    p.z += fz * p.speed * dt;
    this.touch(above);
  }

  /** The sea, the rock and the carrier. */
  private touch(above: number) {
    const p = this.player;
    const { deckY, halfWidth, stern, bow, tower } = CARRIER;
    if (Math.abs(p.x) < halfWidth + 1 && p.z > stern && p.z < bow && p.y < deckY + GEAR) {
      if (above >= deckY - 1) this.touchDeck();
      else {
        this.crash('Hit the carrier');
        p.y = deckY + 5;
        p.pitch = 0.5;
      }
      return;
    }
    if (
      Math.abs(p.x - tower.x) < tower.halfX + 2 &&
      Math.abs(p.z - tower.z) < tower.halfZ + 2 &&
      p.y < tower.top
    ) {
      this.crash('Hit the carrier');
      p.y = Math.max(p.y, tower.top + 1);
      p.pitch = 0.4;
      return;
    }
    const ground = this.world.height(p.x, p.z);
    if (p.y > ground + 1.6) return;
    const rock = ground > 1;
    this.blast(p.x, ground + 1, p.z, rock ? 7 : 9, rock ? 'dust' : 'splash');
    this.crash(rock ? 'Flew into the rock' : 'Crashed into the sea');
    p.y = ground + 2.4;
    p.pitch = Math.max(p.pitch, rock ? 0.75 : 0.32);
    p.pitchRate = 0.3;
    p.speed *= 0.85;
    if (rock) {
      // Bounce towards lower ground.
      const gx = this.world.height(p.x + 8, p.z) - this.world.height(p.x - 8, p.z);
      const gz = this.world.height(p.x, p.z + 8) - this.world.height(p.x, p.z - 8);
      if (Math.hypot(gx, gz) > 1) p.yaw += wrap(Math.atan2(-gx, -gz) - p.yaw) * 0.35;
    }
  }

  private crash(cause: string) {
    if (this.player.safe > 0) return;
    this.player.safe = 1.2;
    this.hurt(this.lo.maxHp * this.mode.crash, cause);
    if (this.state === 'flying') this.say('Pull up!');
  }

  private touchDeck() {
    const p = this.player;
    const { deckY, wires } = CARRIER;
    const home = this.step.kind === 'land';
    const straight = Math.abs(wrap(p.yaw)) < 0.5;
    if (home && straight && p.speed < LANDING_SPEED && p.z < 40) {
      const off = Math.abs(p.z - wires);
      const side = Math.abs(p.x);
      this.grade = this.autoland
        ? 'auto'
        : side < 4 && off < 20
          ? 'perfect'
          : side < 9 && off < 45
            ? 'good'
            : 'safe';
      this.state = 'landed';
      this.stateT = 0;
      this.blast(p.x, deckY, p.z, 2.5, 'dust');
      this.finish();
      return;
    }
    p.y = deckY + GEAR + 0.4;
    p.pitch = Math.max(p.pitch, 0.22);
    p.pitchRate = 0.3;
    if (!home) return;
    this.approach = 0;
    this.say(
      !straight
        ? 'Line up with the deck and try again'
        : p.speed >= LANDING_SPEED
          ? 'Too fast: slow down and try again'
          : 'Too long: try again',
    );
  }

  private finish() {
    const share = { perfect: 1, good: 0.6, safe: 0.3, auto: 0 }[this.grade ?? 'auto'];
    this.bonus = Math.round(this.mission.reward * this.pay * (1 + 0.5 * share));
    this.stars =
      1 +
      (this.player.hp >= this.lo.maxHp * 0.5 ? 1 : 0) +
      (this.grade === 'perfect' || this.grade === 'good' ? 1 : 0);
  }

  hurt(damage: number, cause: string) {
    const p = this.player;
    if (this.state !== 'flying') return;
    p.hp -= damage;
    p.hurt = 0.35;
    if (p.hp > 0.5) return;
    p.hp = 0;
    this.cause = cause;
    this.state = 'dead';
    this.stateT = 0;
    this.blast(p.x, p.y, p.z, 12, 'fire');
  }

  /** A burning wreck on its way down. */
  private fall(b: Body, dt: number): boolean {
    if (b.y <= 0.5) return true;
    b.pitch = Math.max(-1.1, b.pitch - 0.55 * dt);
    b.roll += 2.6 * dt;
    b.speed = Math.max(40, b.speed - 6 * dt);
    const [fx, fy, fz] = forward(b);
    b.x += fx * b.speed * dt;
    b.y += fy * b.speed * dt;
    b.z += fz * b.speed * dt;
    const ground = this.world.height(b.x, b.z);
    if (b.y > ground) return false;
    this.blast(b.x, ground + 1, b.z, 12, ground > 1 ? 'fire' : 'splash');
    b.y = Math.min(b.y, 0);
    b.speed = 0;
    return true;
  }

  private load(dt: number) {
    const p = this.player;
    if (p.missiles < this.lo.missileCap) {
      p.missileT += dt;
      if (p.missileT >= this.lo.missileReload) {
        p.missileT = 0;
        p.missiles++;
      }
    } else p.missileT = 0;
    if (p.flares < this.lo.flareCap) {
      p.flareT += dt;
      if (p.flareT >= this.lo.flareReload) {
        p.flareT = 0;
        p.flares++;
      }
    } else p.flareT = 0;
  }

  // ── Coming home ────────────────────────────────────────────────────────────

  /** The next point on the way home, above any rock that is in between. */
  private homeward(): { x: number; y: number; z: number } {
    const to = this.wayHome();
    if (this.approach === 2) return to;
    const p = this.player;
    const dx = to.x - p.x;
    const dz = to.z - p.z;
    const far = Math.hypot(dx, dz) || 1;
    let top = 0;
    for (let d = 60; d < Math.min(far, 900); d += 60)
      top = Math.max(top, this.world.height(p.x + (dx / far) * d, p.z + (dz / far) * d));
    return top > 0 ? { ...to, y: Math.max(to.y, top + 60) } : to;
  }

  private wayHome(): { x: number; y: number; z: number } {
    const p = this.player;
    if (this.approach === 0) {
      const lined = p.z < -150 && Math.abs(p.x) < 130 && p.y < 260 && Math.abs(wrap(p.yaw)) < 1.2;
      // Already on the way in, straight behind the ship: no need to go around.
      const near =
        lined &&
        p.z < -150 &&
        Math.abs(p.x) < 40 &&
        Math.abs(wrap(p.yaw)) < 0.35 &&
        p.y < glideHeight(p.z) + 35;
      if (near || (lined && p.z < -430)) this.approach = 2;
      // First pass the carrier on one side, then turn in behind it.
      else if (p.z > -420) return { x: p.x < 0 ? -330 : 330, y: 165, z: -640 };
      else this.approach = 1;
    }
    if (this.approach === 1) {
      if (Math.hypot(p.x, p.z - APPROACH.z) < 170) this.approach = 2;
      else return { x: 0, y: APPROACH.y, z: APPROACH.z };
    }
    if (p.z > 60 || (p.z > -200 && Math.abs(p.x) > 60)) {
      this.approach = 0;
      return { x: p.x < 0 ? -330 : 330, y: 165, z: -640 };
    }
    const z = Math.min(CARRIER.wires, Math.max(p.z, APPROACH.z) + 125);
    return { x: 0, y: glideHeight(z), z };
  }

  private autopilot() {
    const p = this.player;
    const to = this.homeward();
    const stick = stickTo(p, to.x, to.y, to.z);
    // Climb over rock well before reaching it.
    let rock = 0;
    for (let d = 40; d <= 320; d += 40) {
      const x = p.x + Math.sin(p.yaw) * d;
      const z = p.z + Math.cos(p.yaw) * d;
      rock = Math.max(rock, this.world.height(x, z));
    }
    if (rock > 0 && p.y < rock + 45) stick.climb = clamp((rock + 60 - p.y) / 15, 0, 1);
    return { ...stick, brake: this.approach === 2 };
  }

  // ── The player's weapons ───────────────────────────────────────────────────

  private lockable(f: Foe): boolean {
    if (f.state === 'falling') return false;
    const p = this.player;
    const dist = Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z);
    return dist < this.lo.lockRange && angleTo(p, f.x, f.y, f.z) < LOCK_CONE;
  }

  private seek(dt: number) {
    const p = this.player;
    let best: Foe | null = null;
    let score = Infinity;
    for (const f of this.foes) {
      if (!this.lockable(f)) continue;
      const dist = Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z);
      // Staying with one target is worth a little: the box must not jump about.
      const s = angleTo(p, f.x, f.y, f.z) + dist / 2600 - (f === this.target ? 0.12 : 0);
      if (s < score) {
        score = s;
        best = f;
      }
    }
    if (best !== this.target) this.lock = 0;
    this.target = best;
    if (best) this.lock = Math.min(1, this.lock + dt / this.lo.lockTime);
  }

  /** Where the gun has to point to hit something that moves. */
  leadPoint(f: Foe, speed: number): { x: number; y: number; z: number; dist: number } {
    const p = this.player;
    const [fx, fy, fz] = forward(f);
    let dist = Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z);
    let x = f.x;
    let y = f.y;
    let z = f.z;
    for (let i = 0; i < 2; i++) {
      const t = dist / speed;
      x = f.x + fx * f.speed * t;
      y = f.y + fy * f.speed * t;
      z = f.z + fz * f.speed * t;
      dist = Math.hypot(x - p.x, y - p.y, z - p.z);
    }
    return { x, y, z, dist };
  }

  private shoot(dt: number) {
    const p = this.player;
    const speed = GUN_SPEED + p.speed;
    this.aim = null;
    for (const f of this.foes) {
      if (f.state === 'falling') continue;
      const lead = this.leadPoint(f, speed);
      if (lead.dist > GUN_RANGE * 1.25) continue;
      const angle = angleTo(p, lead.x, lead.y, lead.z);
      if (angle < 0.6 && (!this.aim || angle < this.aim.angle))
        this.aim = { foe: f, angle, ...lead };
    }
    const aim = this.aim;
    // Close targets look bigger, so the sights are wider for them.
    const cone = aim ? GUN_CONE + Math.min(0.09, aim.foe.def.radius / Math.max(40, aim.dist)) : 0;
    const good = aim !== null && aim.dist < GUN_RANGE && aim.angle < cone;
    this.firing = this.input.fire || (this.input.autoGun && good);
    p.gunCd -= dt;
    if (!this.firing || p.gunCd > 0) return;
    p.gunCd = GUN_GAP;
    this.muzzle = -this.muzzle;
    const [fx, fy, fz] = forward(p);
    const sx = p.x + Math.cos(p.yaw) * this.muzzle * 1.1 + fx * 5;
    const sy = p.y - 0.3 + fy * 5;
    const sz = p.z - Math.sin(p.yaw) * this.muzzle * 1.1 + fz * 5;
    let [dx, dy, dz] = [fx, fy, fz];
    if (good) {
      const d = Math.hypot(aim.x - sx, aim.y - sy, aim.z - sz) || 1;
      dx = (aim.x - sx) / d;
      dy = (aim.y - sy) / d;
      dz = (aim.z - sz) / d;
    }
    this.addShot(sx, sy, sz, dx, dy, dz, speed, 0.007, this.lo.gun, true, null);
  }

  // ── Enemies ────────────────────────────────────────────────────────────────

  private spawn(kind: FoeKind, at: Point, i: number, of: number) {
    if (this.foes.length >= MAX_FOES) return;
    const def = FOES[kind];
    const p = this.player;
    let [x, y, z] = at;
    if (def.surface) [x, y, z] = this.site(kind, at);
    else if (kind === 'balloon') {
      x += (i - (of - 1) / 2) * 70;
      y += Math.sin(i * 2.1) * 22;
      z += Math.cos(i * 1.7) * 90;
    } else {
      x += (i - (of - 1) / 2) * 62 + (this.rnd() - 0.5) * 30;
      y += (this.rnd() - 0.5) * 50;
      z += (this.rnd() - 0.5) * 120;
      y = Math.max(y, this.world.height(x, z) + 60);
    }
    const hp = def.hp * this.mode.enemyHp * missionHp(this.mission.n);
    this.foes.push({
      id: this.nextId++,
      kind,
      def,
      x,
      y,
      z,
      yaw: def.surface ? this.rnd() * 6 : Math.atan2(p.x - x, p.z - z),
      pitch: 0,
      roll: 0,
      speed: def.surface || kind === 'balloon' ? 0 : def.speed,
      hp,
      maxHp: hp,
      state: def.surface || kind === 'balloon' ? 'still' : 'circle',
      t: 0,
      seed: this.rnd() * 100,
      gunCd: 1 + this.rnd() * 2,
      burst: 0,
      missileCd: def.missile * (0.35 + this.rnd() * 0.6),
      evadeCd: 2,
      flareCd: 4,
      hunted: 0,
      wantYaw: 0,
      wantPitch: 0,
      hurt: 0,
    });
  }

  /** A free place for something that stands on land or floats on the sea. */
  private site(kind: FoeKind, at: Point): [number, number, number] {
    const afloat = kind === 'ship';
    const apart = afloat ? 210 : 85;
    let best: [number, number, number] = [at[0], this.world.height(at[0], at[2]), at[2]];
    for (let tries = 0; tries < 60; tries++) {
      const a = this.rnd() * Math.PI * 2;
      const d = (afloat ? 330 : 190) * Math.sqrt(this.rnd());
      const x = at[0] + Math.sin(a) * d;
      const z = at[2] + Math.cos(a) * d;
      const h = this.world.height(x, z);
      if (this.foes.some((f) => Math.hypot(f.x - x, f.z - z) < apart)) continue;
      if (afloat) {
        const clear = [0, 1, 2, 3, 4, 5].every(
          (k) => this.world.height(x + Math.sin(k) * 60, z + Math.cos(k) * 60) < 0.5,
        );
        if (h < 0.5 && clear) return [x, 0, z];
      } else if (h > 9) return [x, h, z];
      best = [x, afloat ? 0 : h, z];
    }
    return best;
  }

  private moveFoes(dt: number) {
    const p = this.player;
    const playing = this.state === 'flying';
    // Only so many attack at once; the nearest go first.
    let attackers = 0;
    let next: Foe | null = null;
    let near = Infinity;
    for (const f of this.foes) {
      if (f.state === 'attack') attackers++;
      if (f.state !== 'circle' || f.kind === 'bomber') continue;
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d < near) {
        near = d;
        next = f;
      }
    }
    if (playing && next && attackers < this.mode.attackers && near < 1100) next.state = 'attack';

    for (let i = this.foes.length - 1; i >= 0; i--) {
      const f = this.foes[i]!;
      f.t = Math.max(0, f.t - dt);
      f.hurt = Math.max(0, f.hurt - dt);
      if (f.state === 'falling') {
        if (this.fall(f, dt) || f.t <= 0) {
          if (f.y > 1) this.blast(f.x, f.y, f.z, 14, 'fire');
          this.foes.splice(i, 1);
        }
        continue;
      }
      f.gunCd -= dt;
      f.missileCd -= dt;
      f.evadeCd -= dt;
      f.flareCd -= dt;
      if (f.kind === 'balloon') {
        f.y += Math.sin(this.time * 1.3 + f.seed) * 2.2 * dt;
        continue;
      }
      if (f.kind === 'bomber') this.flyBomber(f, dt);
      else if (f.def.surface) this.runSite(f, dt, playing);
      else this.flyFighter(f, dt, playing);
    }
  }

  private advance(f: Foe, yaw: number, pitch: number, speed: number, dt: number, agile = 1) {
    const ahead = this.world.height(
      f.x + Math.sin(f.yaw) * f.speed * 1.4,
      f.z + Math.cos(f.yaw) * f.speed * 1.4,
    );
    if (f.y < ahead + 38) pitch = Math.max(pitch, 0.55);
    if (f.y > AREA.ceiling) pitch = -0.3;
    const max = f.def.turn * agile;
    const rate = clamp(wrap(yaw - f.yaw) * 2.6, -max, max);
    f.yaw = wrap(f.yaw + rate * dt);
    f.roll += (clamp((rate / f.def.turn) * 1.15, -1.3, 1.3) - f.roll) * Math.min(1, dt * 4);
    f.pitch += clamp((clamp(pitch, -0.8, 0.8) - f.pitch) * 2.4, -max * 0.9, max * 0.9) * dt;
    f.speed += (speed - f.speed) * Math.min(1, dt * 0.9);
    const [fx, fy, fz] = forward(f);
    f.x += fx * f.speed * dt;
    f.y = Math.max(this.world.height(f.x, f.z) + 6, f.y + fy * f.speed * dt);
    f.z += fz * f.speed * dt;
  }

  private flyFighter(f: Foe, dt: number, playing: boolean) {
    const p = this.player;
    const to = bearing(f, p.x, p.y, p.z);
    const skill = f.kind === 'boss' ? 1.6 : f.kind === 'ace' ? 1.3 : f.kind === 'fighter' ? 1 : 0.6;

    // Being aimed at for a while makes them break away.
    const chased = playing && to.dist < 420 && angleTo(p, f.x, f.y, f.z) < 0.2;
    f.hunted = chased ? f.hunted + dt : Math.max(0, f.hunted - dt * 2);
    if (f.state !== 'evade' && f.evadeCd <= 0 && f.hunted > 1.5 / skill) {
      f.state = 'evade';
      f.t = 1.3 + this.rnd() * 0.9;
      f.evadeCd = f.t + 4.2 / skill;
      f.wantYaw = f.yaw + (this.rnd() < 0.5 ? -1 : 1) * (1.4 + this.rnd());
      f.wantPitch = f.y < 90 ? 0.5 : (this.rnd() - 0.45) * 1.3;
    }

    if (!playing) {
      this.advance(f, f.yaw + 0.4, 0.05, f.def.speed, dt);
      return;
    }
    if (f.state === 'evade') {
      this.advance(f, f.wantYaw, f.wantPitch, f.def.speed * 1.12, dt, 1.15);
      if (f.t <= 0) f.state = 'circle';
      return;
    }
    if (f.state === 'extend') {
      this.advance(f, f.wantYaw, 0.12, f.def.speed * 1.2, dt);
      if (f.t <= 0) f.state = 'circle';
      return;
    }
    if (f.state === 'circle') {
      const a = this.time * 0.22 + f.seed;
      const r = 300 + (f.seed % 7) * 18;
      const c = bearing(
        f,
        p.x + Math.sin(a) * r,
        Math.max(70, p.y + 35 * Math.sin(f.seed)),
        p.z + Math.cos(a) * r,
      );
      this.advance(f, c.yaw, c.pitch, f.def.speed * (c.dist > 420 ? 1.35 : 1), dt);
      return;
    }
    // Attack: aim ahead of the player, and break off before flying into them.
    if (to.dist < 58) {
      f.state = 'extend';
      f.t = 2 + this.rnd() * 1.4;
      f.wantYaw = f.yaw + (this.rnd() - 0.5) * 1.6;
      return;
    }
    const lead = Math.min(1.2, to.dist / FOE_SHOT);
    const [px, py, pz] = forward(p);
    const aim = bearing(
      f,
      p.x + px * p.speed * lead,
      p.y + py * p.speed * lead,
      p.z + pz * p.speed * lead,
    );
    const pace =
      to.dist > 480
        ? f.def.speed * 1.4
        : clamp(p.speed + (to.dist - 170) * 0.2, f.def.speed * 0.72, f.def.speed * 1.12);
    this.advance(f, aim.yaw, aim.pitch, pace, dt);
    const nose = angleTo(
      f,
      p.x + px * p.speed * lead,
      p.y + py * p.speed * lead,
      p.z + pz * p.speed * lead,
    );
    if (to.dist < 340 && nose < 0.13) this.gun(f, 5, 1.9 / skill, dt);
    else f.burst = 0;
    if (to.dist > 210 && to.dist < 760 && nose < 0.4) this.foeMissile(f);
  }

  private flyBomber(f: Foe, dt: number) {
    const p = this.player;
    const flat = Math.hypot(f.x, f.z);
    if (f.state === 'extend') {
      this.advance(f, f.wantYaw, 0.02, f.def.speed, dt);
      if (f.t <= 0) f.state = 'circle';
    } else {
      const home = bearing(f, 0, 145, 0);
      this.advance(f, home.yaw, home.pitch, f.def.speed, dt);
      if (flat < 70) {
        f.state = 'extend';
        f.t = 11;
        f.wantYaw = f.yaw;
        for (let i = 0; i < 3; i++)
          this.blast(
            (this.rnd() - 0.5) * 24,
            CARRIER.deckY + 1,
            (this.rnd() - 0.5) * 130,
            11,
            'fire',
          );
        this.carrierHp -= 30 * this.mode.enemyDamage;
        this.say('The carrier is hit!');
        if (this.carrierHp <= 0 && this.state === 'flying') {
          this.carrierHp = 0;
          this.state = 'lost';
          this.cause = 'The bombers sank the carrier';
        }
      }
    }
    // The tail gunner only sees what is behind.
    const to = bearing(f, p.x, p.y, p.z);
    const behind = Math.abs(wrap(to.yaw - f.yaw)) > 2.4;
    if (this.state === 'flying' && behind && to.dist < 270) this.gun(f, 4, 2.4, dt);
    else f.burst = 0;
  }

  private runSite(f: Foe, dt: number, playing: boolean) {
    if (f.kind === 'ship') {
      f.x += Math.sin(f.yaw) * 1.5 * dt;
      f.z += Math.cos(f.yaw) * 1.5 * dt;
    }
    if (!playing) return;
    const p = this.player;
    const dist = Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z);
    if (f.def.gun > 0 && dist < 480) this.gun(f, 4, 1.7, dt);
    if (f.def.missile > 0 && dist > 170 && dist < 900) this.foeMissile(f);
  }

  /** Fires in short bursts. */
  private gun(f: Foe, length: number, pause: number, dt: number) {
    if (f.burst <= 0) {
      if (f.gunCd > 0) return;
      f.burst = length;
      f.gunCd = 0;
    }
    f.gunCd -= dt;
    if (f.gunCd > 0) return;
    f.gunCd = 0.1;
    f.burst--;
    if (f.burst <= 0) f.gunCd = pause * (0.8 + this.rnd() * 0.5);
    const p = this.player;
    const [px, py, pz] = forward(p);
    const dist = Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z);
    const t = dist / FOE_SHOT;
    const dx = p.x + px * p.speed * t - f.x;
    const dy = p.y + py * p.speed * t - f.y;
    const dz = p.z + pz * p.speed * t - f.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const damage = f.def.gun * this.mode.enemyDamage * missionDamage(this.mission.n);
    const start = f.def.surface ? 10 : 6;
    this.addShot(
      f.x + (dx / d) * start,
      f.y + (dy / d) * start + (f.def.surface ? 6 : 0),
      f.z + (dz / d) * start,
      dx / d,
      dy / d,
      dz / d,
      FOE_SHOT,
      this.mode.spread,
      damage,
      false,
      f.kind,
    );
  }

  private foeMissile(f: Foe) {
    if (f.missileCd > 0 || f.def.missile <= 0) return;
    if (this.mode.id === 'easy' && this.mission.n < 4) return;
    const flying = this.missiles.filter((m) => !m.mine && !m.flare && !m.lost).length;
    if (flying >= Math.min(4, this.mode.attackers)) return;
    f.missileCd = (f.def.missile * (0.8 + this.rnd() * 0.5)) / this.lo.jet.signature;
    const p = this.player;
    const up = f.def.surface;
    const d = Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z) || 1;
    this.incoming(f.x, f.y + (up ? 8 : -2), f.z, [
      (p.x - f.x) / d,
      (p.y - f.y) / d + (up ? 0.7 : 0),
      (p.z - f.z) / d,
    ]);
  }

  private incoming(x: number, y: number, z: number, dir: [number, number, number]) {
    this.addMissile({
      x,
      y,
      z,
      dx: dir[0],
      dy: dir[1],
      dz: dir[2],
      speed: 95,
      turn: 0.95 + 0.12 * this.mode.attackers,
      damage: 22 * this.mode.enemyDamage * missionDamage(this.mission.n),
      blast: 6,
      surface: 1,
      life: 8.5,
      mine: false,
      foe: 0,
    });
  }

  hurtFoe(f: Foe, damage: number) {
    if (f.state === 'falling') return;
    f.hp -= damage;
    f.hurt = 0.12;
    if (f.hp > 0) return;
    if (f.kind !== 'balloon') this.kills++;
    this.credits += f.def.credits * this.pay * missionCredits(this.mission.n);
    if (this.target === f) this.target = null;
    if (f.def.surface || f.kind === 'balloon') {
      const big = f.kind === 'balloon' ? 5 : f.kind === 'ship' ? 30 : 20;
      this.blast(
        f.x,
        f.y + (f.def.surface ? 5 : 0),
        f.z,
        big,
        f.kind === 'balloon' ? 'spark' : 'fire',
      );
      this.foes.splice(this.foes.indexOf(f), 1);
      return;
    }
    // Jets go down burning.
    this.blast(f.x, f.y, f.z, f.kind === 'bomber' ? 16 : 10, 'fire');
    f.state = 'falling';
    f.t = 3.4;
  }

  // ── Bullets, missiles and flares ───────────────────────────────────────────

  private addShot(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    speed: number,
    spread: number,
    damage: number,
    mine: boolean,
    by: FoeKind | null,
  ) {
    if (this.shots.length >= MAX_SHOTS) this.shots.shift();
    const wild = () => (this.rnd() + this.rnd() - 1) * spread;
    this.shots.push({
      x,
      y,
      z,
      vx: (dx + wild()) * speed,
      vy: (dy + wild()) * speed,
      vz: (dz + wild()) * speed,
      life: mine ? 1.05 : 1.5,
      damage,
      mine,
      by,
    });
  }

  private addMissile(m: Omit<Missile, 'flare' | 'lost'>) {
    if (this.missiles.length >= MAX_MISSILES) return;
    const d = Math.hypot(m.dx, m.dy, m.dz) || 1;
    this.missiles.push({
      ...m,
      dx: m.dx / d,
      dy: m.dy / d,
      dz: m.dz / d,
      flare: null,
      lost: false,
    });
  }

  private moveShots(dt: number) {
    const p = this.player;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]!;
      const ox = s.x;
      const oy = s.y;
      const oz = s.z;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.life -= dt;
      let gone = s.life <= 0;
      if (s.mine) {
        for (const f of this.foes) {
          if (f.state === 'falling' || !passes(ox, oy, oz, s, f.x, f.y, f.z, f.def.radius))
            continue;
          this.blast(s.x, s.y, s.z, 1.6, 'spark');
          this.hurtFoe(f, s.damage);
          gone = true;
          break;
        }
      } else if (this.state === 'flying' && passes(ox, oy, oz, s, p.x, p.y, p.z, 3.4)) {
        this.blast(p.x, p.y, p.z, 1.6, 'spark');
        this.hurt(s.damage, s.by ? `Shot down by ${a(FOES[s.by].name)}` : 'Shot down');
        gone = true;
      }
      if (!gone && s.y < 60) {
        const ground = this.world.height(s.x, s.z);
        if (s.y < ground) {
          gone = true;
          if (this.rnd() < 0.5) this.blast(s.x, ground, s.z, 1.8, ground > 1 ? 'dust' : 'splash');
        }
      }
      if (gone) this.shots.splice(i, 1);
    }
  }

  private moveMissiles(dt: number) {
    const p = this.player;
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i]!;
      m.life -= dt;
      const top = m.mine ? this.lo.missile.speed : 150 + 8 * this.mode.attackers;
      m.speed = Math.min(top, m.speed + 130 * dt);

      let goal: { x: number; y: number; z: number } | null = null;
      let reach = 5;
      let foe: Foe | undefined;
      if (m.mine) {
        foe = this.foes.find((f) => f.id === m.foe && f.state !== 'falling');
        if (!foe) {
          // Its target is gone: take the next one that is roughly ahead.
          foe = this.foes.find(
            (f) =>
              f.state !== 'falling' &&
              Math.hypot(f.x - m.x, f.y - m.y, f.z - m.z) < 420 &&
              ahead(m, f) > 0.6,
          );
          m.foe = foe?.id ?? 0;
        }
        if (foe) {
          goal = foe;
          reach = foe.def.radius;
          const dist = Math.hypot(foe.x - m.x, foe.y - m.y, foe.z - m.z);
          if ((foe.kind === 'ace' || foe.kind === 'boss') && foe.flareCd <= 0 && dist < 130) {
            // The best pilots carry flares too.
            foe.flareCd = foe.kind === 'boss' ? 6 : 9;
            if (this.rnd() < 0.5) {
              const flare = { x: foe.x, y: foe.y, z: foe.z, vx: 0, vy: -8, vz: 0, life: 2 };
              if (this.flares.length < MAX_FLARES) this.flares.push(flare);
              m.flare = flare;
            }
          }
        }
      } else if (this.state === 'flying' && !m.lost) {
        goal = p;
        // A hard turn at the right moment shakes it off.
        if (ahead(m, p) < 0.25 && m.life < 7.5) m.lost = true;
      }
      if (m.flare) {
        goal = m.flare.life > 0 ? m.flare : null;
        reach = 4;
        if (!goal && !m.mine) m.lost = true;
        if (!goal) m.flare = null;
      }
      if (goal) home(m, goal, m.turn * dt);
      const ox = m.x;
      const oy = m.y;
      const oz = m.z;
      m.x += m.dx * m.speed * dt;
      m.y += m.dy * m.speed * dt;
      m.z += m.dz * m.speed * dt;

      let gone = m.life <= 0;
      if (goal && passes(ox, oy, oz, m, goal.x, goal.y, goal.z, reach)) {
        gone = true;
        if (goal === p) {
          this.blast(p.x, p.y, p.z, 6, 'fire');
          this.hurt(m.damage, 'Hit by a missile');
        } else if (foe && goal === foe) {
          this.blast(m.x, m.y, m.z, m.blast * 0.8, 'fire');
          for (const f of [...this.foes]) {
            const near = Math.hypot(f.x - m.x, f.y - m.y, f.z - m.z) < m.blast + f.def.radius;
            if (f !== foe && !near) continue;
            const power = f === foe ? 1 : 0.6;
            this.hurtFoe(f, m.damage * power * (f.def.surface ? m.surface : 1));
          }
        } else this.blast(m.x, m.y, m.z, 4, 'fire');
      } else if (m.y < this.world.height(m.x, m.z)) {
        gone = true;
        this.blast(m.x, m.y + 1, m.z, 6, m.y > 1 ? 'dust' : 'splash');
      } else if (gone) this.blast(m.x, m.y, m.z, 3, 'fire');
      if (gone) this.missiles.splice(i, 1);
    }
  }

  private moveFlares(dt: number) {
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i]!;
      f.life -= dt;
      f.vy -= 9 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      if (f.life <= 0 || f.y < 0) this.flares.splice(i, 1);
    }
  }

  // ── The mission ────────────────────────────────────────────────────────────

  private checkStep(dt: number) {
    const p = this.player;
    const s = this.step;
    this.seen = false;
    switch (s.kind) {
      case 'takeoff':
        if (p.y > 42 || p.z > 380) this.nextStep('Good launch!');
        break;
      case 'fly':
        if (Math.hypot(p.x - s.to[0], p.z - s.to[2]) < 170) this.nextStep('You are there');
        break;
      case 'rings':
        this.checkRing(s.points);
        if (s.ceiling !== undefined && this.step === s) this.checkCeiling(s.ceiling, dt);
        break;
      case 'fight':
        if (this.alive.length === 0) this.nextStep('All clear!');
        break;
      case 'land':
        break;
    }
  }

  private checkRing(points: readonly Point[]) {
    const p = this.player;
    const r = points[this.ring];
    if (!r) return;
    const hit = Math.hypot(p.x - r[0], p.y - r[1], p.z - r[2]) < RING_RADIUS + 2;
    // A missed ring doesn't have to be flown again.
    const from = this.ring > 0 ? points[this.ring - 1]! : ([0, 0, 0] as const);
    const wx = r[0] - from[0];
    const wz = r[2] - from[2];
    const past = ((p.x - r[0]) * wx + (p.z - r[2]) * wz) / (Math.hypot(wx, wz) || 1);
    if (!hit && past < 45) return;
    if (hit) {
      this.ringsHit++;
      this.credits += 6 * this.pay;
      this.blast(r[0], r[1], r[2], 5, 'spark');
    }
    this.ring++;
    if (this.ring >= points.length) this.nextStep(hit ? 'Well flown!' : 'On to the next step');
    else if (!hit) this.say('Missed that one: on to the next');
  }

  private checkCeiling(ceiling: number, dt: number) {
    const p = this.player;
    this.seen = p.y > ceiling;
    if (!this.seen) {
      this.seenT = Math.max(0, this.seenT - dt);
      return;
    }
    if (this.messageT < 0.3) this.say('Their radar sees you: fly lower!');
    this.seenT += dt;
    if (this.seenT < 2.4) return;
    this.seenT = -2.5;
    const [fx, , fz] = forward(p);
    this.incoming(p.x + fx * 520, 160, p.z + fz * 520, [-fx, 0, -fz]);
  }

  private nextStep(note: string) {
    const p = this.player;
    this.stepIndex++;
    this.ring = 0;
    this.groupSize = 0;
    this.say(note);
    // A short breather: some repairs between the steps.
    p.hp = Math.min(this.lo.maxHp, p.hp + this.lo.maxHp * 0.2);
    const s = this.step;
    if (s.kind !== 'fight') return;
    for (const [kind, count] of s.foes)
      for (let i = 0; i < count; i++) this.spawn(kind, s.at, i, count);
    this.groupSize = this.alive.length;
  }

  private say(text: string) {
    this.message = text;
    this.messageT = 2.6;
  }

  private blast(x: number, y: number, z: number, size: number, kind: Blast['kind']) {
    if (this.blasts.length < 60) this.blasts.push({ x, y, z, size, kind });
  }

  /** Mulberry32: the same seed always plays out the same way. */
  private rnd(): number {
    this.rng = (this.rng + 0x6d2b79f5) >>> 0;
    let t = this.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private pick(n: number): number {
    return Math.min(n - 1, Math.floor(this.rnd() * n));
  }
}

/** "a fighter", "an ace". */
const a = (name: string) =>
  `${/^[A-Z]/.test(name) ? 'the' : /^[aeiou]/.test(name) ? 'an' : 'a'} ${name}`;

/** Whether a path from the old to the new position comes within `r` of a point. */
function passes(
  ox: number,
  oy: number,
  oz: number,
  to: { x: number; y: number; z: number },
  cx: number,
  cy: number,
  cz: number,
  r: number,
): boolean {
  const dx = to.x - ox;
  const dy = to.y - oy;
  const dz = to.z - oz;
  const len = dx * dx + dy * dy + dz * dz;
  const t = len > 0 ? clamp(((cx - ox) * dx + (cy - oy) * dy + (cz - oz) * dz) / len, 0, 1) : 0;
  const ex = ox + dx * t - cx;
  const ey = oy + dy * t - cy;
  const ez = oz + dz * t - cz;
  return ex * ex + ey * ey + ez * ez < r * r;
}

/** How far a point is ahead of a missile: 1 straight ahead, 0 beside it, -1 behind. */
function ahead(m: Missile, to: { x: number; y: number; z: number }): number {
  const dx = to.x - m.x;
  const dy = to.y - m.y;
  const dz = to.z - m.z;
  return (dx * m.dx + dy * m.dy + dz * m.dz) / (Math.hypot(dx, dy, dz) || 1);
}

/** Turns a missile towards a point by at most `max` radians. */
function home(m: Missile, to: { x: number; y: number; z: number }, max: number) {
  let dx = to.x - m.x;
  let dy = to.y - m.y;
  let dz = to.z - m.z;
  const d = Math.hypot(dx, dy, dz) || 1;
  dx /= d;
  dy /= d;
  dz /= d;
  const angle = Math.acos(clamp(dx * m.dx + dy * m.dy + dz * m.dz, -1, 1));
  if (angle < 1e-4) return;
  const k = Math.min(1, max / angle);
  m.dx += (dx - m.dx) * k;
  m.dy += (dy - m.dy) * k;
  m.dz += (dz - m.dz) * k;
  const n = Math.hypot(m.dx, m.dy, m.dz) || 1;
  m.dx /= n;
  m.dy /= n;
  m.dz /= n;
}
