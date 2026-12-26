import {
  loadout,
  NO_UPGRADES,
  type JetId,
  type Loadout,
  type Mode,
  type Upgrades,
} from './content';
import { angleTo, bearing, clamp, JetSim, stickTo, STEP, wrap } from './sim';

/** Helpers for tests: a loadout, a mission and a pilot that flies it by itself. */

export const kit = (jet: JetId = 'kestrel', up: Partial<Upgrades> = {}): Loadout =>
  loadout(jet, 'viper', 1, { ...NO_UPGRADES, ...up });

export function flight(mission = 1, mode: Mode = 'easy', seed = 7, lo = kit()): JetSim {
  return new JetSim({ seed, mission, mode, loadout: lo });
}

/** Moves the stick, trigger and buttons like a decent player would. */
export function pilot(sim: JetSim) {
  const { input, player: p } = sim;
  Object.assign(input, {
    turn: 0,
    climb: 0,
    boost: false,
    brake: false,
    fire: false,
    autoGun: true,
  });
  if (sim.state === 'deck') sim.launch();
  if (sim.state !== 'flying') return;
  const threat = sim.threat();
  if (threat && threat.dist < 190 && p.flares > 0 && Math.floor(sim.time * 60) % 20 === 0)
    sim.dropFlares();
  const s = sim.step;
  let to = sim.guide();
  if (s.kind === 'takeoff') to = { x: 0, y: 90, z: 900 };
  if (s.kind === 'land') {
    input.brake = p.z < -120 && p.z > -700 && Math.abs(p.x) < 60;
    input.boost = !input.brake && Math.hypot(p.x, p.z + 700) > 700;
  }
  if (s.kind === 'fly') input.boost = true;
  if (s.kind === 'fight') {
    let foe = null;
    let best = Infinity;
    for (const f of sim.alive) {
      const d = bearing(p, f.x, f.y, f.z).dist + angleTo(p, f.x, f.y, f.z) * 160;
      if (d < best) {
        best = d;
        foe = f;
      }
    }
    if (!foe) return;
    const lead = sim.leadPoint(foe, 460 + p.speed);
    to = lead;
    if (foe.def.surface) {
      // Dive at it, then pull away over the top and come round again.
      const dist = Math.hypot(foe.x - p.x, foe.z - p.z);
      const away = Math.abs(wrap(bearing(p, foe.x, 0, foe.z).yaw - p.yaw)) > 0.9;
      if (dist < 150 || (away && dist < 420))
        to = { x: p.x + Math.sin(p.yaw) * 300, y: 170, z: p.z + Math.cos(p.yaw) * 300 };
      else if (dist > 420) to = { x: foe.x, y: Math.max(120, foe.y + 90), z: foe.z };
    } else {
      input.boost = lead.dist > 420;
      input.brake = lead.dist < 90;
    }
    if (sim.lock >= 1 && p.missiles > 0 && Math.floor(sim.time * 60) % 45 === 0) sim.fireMissile();
  }
  if (!to) return;
  const stick = stickTo(p, to.x, to.y, to.z);
  input.turn = stick.turn;
  input.climb = stick.climb;
  // Mind the hills.
  const h = Math.max(
    sim.world.height(p.x + Math.sin(p.yaw) * 90, p.z + Math.cos(p.yaw) * 90),
    sim.world.height(p.x + Math.sin(p.yaw) * 180, p.z + Math.cos(p.yaw) * 180),
  );
  if (s.kind !== 'land' && s.kind !== 'rings' && p.y < h + 30)
    input.climb = clamp((h + 40 - p.y) / 20, 0, 1);
}

export function run(sim: JetSim, seconds: number, until: () => boolean = () => false) {
  for (let i = 0; i < seconds / STEP && !until(); i++) sim.advanceTime(STEP);
}

/** Flies a whole mission. */
export function fly(sim: JetSim, seconds = 600): JetSim {
  const over = () => sim.state === 'won' || sim.state === 'dead' || sim.state === 'lost';
  for (let i = 0; i < seconds / STEP && !over(); i++) {
    pilot(sim);
    sim.advanceTime(STEP);
  }
  return sim;
}
