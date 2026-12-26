import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_LENGTH,
  JETS,
  MISSILES,
  MODES,
  PAINTS,
  UPGRADES,
  mission,
  missileUpgradeCost,
  upgradeCost,
  type FoeKind,
  type Mode,
} from './content';
import {
  buyJet,
  buyMissile,
  buyPaint,
  buyUpgrade,
  emptySave,
  loadSave,
  saveLoadout,
  upgradeMissile,
  writeSave,
} from './meta';
import { type JetSim, MAX_FOES, forward, stickTo, type Foe } from './sim';
import { flight, fly, kit, run } from './testing';
import { CARRIER, World } from './world';

/** In the air, right away, at a certain step of a mission. */
function airborne(n = 2, mode: Mode = 'normal', lo = kit()): JetSim {
  const sim = flight(n, mode, 7, lo);
  sim.launch();
  run(sim, 8, () => sim.stepIndex > 0);
  expect(sim.stepIndex).toBe(1);
  return sim;
}

/** Skips to the way home. */
function homeward(n = 2, mode: Mode = 'normal'): JetSim {
  const sim = airborne(n, mode);
  sim.stepIndex = sim.mission.steps.length - 1;
  sim.foes.length = 0;
  return sim;
}

function place(sim: JetSim, x: number, y: number, z: number, yaw = 0, pitch = 0) {
  Object.assign(sim.player, { x, y, z, yaw, pitch, yawRate: 0, pitchRate: 0, safe: 0 });
}

/** One enemy that hangs still in front of the jet. */
function foeAhead(sim: JetSim, kind: FoeKind = 'scout', dist = 200): Foe {
  sim.stepIndex = sim.mission.steps.findIndex((s) => s.kind === 'fight');
  sim.foes.length = 0;
  (sim as unknown as { spawn(k: FoeKind, at: number[], i: number, of: number): void }).spawn(
    kind,
    [0, 200, 0],
    0,
    1,
  );
  const f = sim.foes[0]!;
  place(sim, 0, 200, 0);
  Object.assign(f, { x: 0, y: 200, z: dist, yaw: 0, pitch: 0, speed: 0, state: 'still' });
  f.def = { ...f.def, speed: 0, turn: 0, gun: 0, missile: 0 };
  return f;
}

describe('missions', () => {
  it('all start on the catapult and end with a landing', () => {
    for (let n = 1; n <= 200; n++) {
      const m = mission(n);
      expect(m.n).toBe(n);
      expect(m.steps[0]!.kind).toBe('takeoff');
      expect(m.steps.at(-1)!.kind).toBe('land');
      expect(m.steps.length).toBeGreaterThanOrEqual(4);
      for (const s of m.steps) {
        if (s.kind !== 'fight') continue;
        const group = s.foes.reduce((sum, [, count]) => sum + count, 0);
        expect(group).toBeGreaterThan(0);
        expect(group).toBeLessThanOrEqual(MAX_FOES);
      }
    }
  });

  it('go on after the campaign and keep paying more', () => {
    expect(mission(CAMPAIGN_LENGTH + 1).name).not.toBe(mission(CAMPAIGN_LENGTH).name);
    expect(mission(80).reward).toBeGreaterThan(mission(20).reward);
  });

  it('never put a ring or a meeting point inside the rock', () => {
    for (let n = 1; n <= 40; n++) {
      const m = mission(n);
      const world = new World(m.map);
      for (const s of m.steps) {
        const points = s.kind === 'rings' ? s.points : s.kind === 'fly' ? [s.to] : [];
        for (const [x, y, z] of points) {
          expect(y - world.height(x, z), `${m.name} at ${x},${z}`).toBeGreaterThan(20);
          if (s.kind === 'rings' && s.ceiling) expect(y).toBeLessThan(s.ceiling - 20);
        }
      }
    }
  });

  it('leave the sea around the carrier free of rock', () => {
    for (const map of ['open', 'islands', 'harbour', 'base', 'fjord'] as const) {
      const world = new World(map);
      for (let z = -1100; z <= 420; z += 40)
        for (let x = -360; x <= 360; x += 40)
          expect(world.height(x, z), `${map} at ${x},${z}`).toBe(0);
    }
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])(
    'number %i can be flown from take-off to landing',
    (n) => {
      // Later missions expect a jet with some upgrades.
      const level = Math.max(0, n - 10);
      const lo = kit('kestrel', { armor: level, gun: level, rack: level });
      for (const seed of [1, 2]) {
        const sim = fly(flight(n, 'easy', seed, lo));
        expect(sim.state, `${sim.mission.name}, seed ${seed}: ${sim.cause}`).toBe('won');
        expect(sim.stepIndex).toBe(sim.mission.steps.length - 1);
        expect(sim.bonus).toBeGreaterThan(0);
        expect(sim.stars).toBeGreaterThanOrEqual(1);
      }
    },
  );

  it('play out the same way from the same seed', () => {
    const a = fly(flight(5, 'normal', 3));
    const b = fly(flight(5, 'normal', 3));
    expect([a.time, a.player.x, a.player.hp, a.credits]).toEqual([
      b.time,
      b.player.x,
      b.player.hp,
      b.credits,
    ]);
  });
});

describe('flying', () => {
  it('waits on deck until the catapult is fired', () => {
    const sim = flight();
    run(sim, 3);
    expect(sim.state).toBe('deck');
    expect(sim.player.z).toBe(CARRIER.start);
    sim.launch();
    run(sim, 6, () => sim.stepIndex === 1);
    expect(sim.state).toBe('flying');
    expect(sim.player.y).toBeGreaterThan(CARRIER.deckY);
  });

  it('turns where the stick points, and levels out when it is let go', () => {
    const sim = homeward();
    place(sim, 0, 300, 600);
    sim.input.turn = 1;
    sim.input.climb = 1;
    run(sim, 1);
    expect(sim.player.yaw).toBeGreaterThan(0.5);
    expect(sim.player.pitch).toBeGreaterThan(0.4);
    expect(sim.player.roll).toBeGreaterThan(0.5);
    sim.input.turn = 0;
    sim.input.climb = 0;
    run(sim, 6);
    expect(Math.abs(sim.player.roll)).toBeLessThan(0.05);
    expect(Math.abs(sim.player.pitch)).toBeLessThan(0.1);
  });

  it('is faster with the afterburner and turns tighter with the brake', () => {
    const speed = (keys: object) => {
      const sim = homeward();
      place(sim, 0, 300, 600);
      Object.assign(sim.input, keys);
      run(sim, 4);
      return sim.player.speed;
    };
    const cruise = speed({});
    expect(speed({ boost: true })).toBeGreaterThan(cruise * 1.4);
    expect(speed({ brake: true })).toBeLessThan(cruise * 0.7);
    const turned = (keys: object) => {
      const sim = homeward();
      place(sim, 0, 300, 600);
      Object.assign(sim.input, keys);
      run(sim, 3);
      sim.input.turn = 1;
      const from = sim.player.yaw;
      run(sim, 1);
      return sim.player.yaw - from;
    };
    expect(turned({ brake: true })).toBeGreaterThan(turned({ boost: true }) * 1.2);
  });

  it('turns back at the edge of the area', () => {
    const sim = homeward();
    place(sim, 2700, 300, 1100, Math.PI / 2);
    run(sim, 25);
    expect(Math.hypot(sim.player.x - 100, sim.player.z - 1100)).toBeLessThan(2900);
    expect(sim.state).toBe('flying');
  });

  it('bounces off the sea at a price, and in Hell the first touch is the last', () => {
    const dive = (mode: Mode) => {
      const sim = homeward(2, mode);
      place(sim, 0, 40, 600, 0, -0.9);
      sim.input.climb = -1;
      run(sim, 1.2);
      return sim;
    };
    const easy = dive('easy');
    expect(easy.state).toBe('flying');
    const hard = dive('difficult');
    expect(hard.state).toBe('flying');
    expect(hard.player.hp).toBeLessThan(hard.lo.maxHp);
    expect(hard.player.y).toBeGreaterThan(0);
    const hell = dive('hell');
    expect(hell.state).toBe('dead');
    expect(hell.cause).toBe('Crashed into the sea');
  });

  it('counts missed rings as flown past, and pays for the ones that are hit', () => {
    const sim = airborne(1);
    const step = sim.step;
    if (step.kind !== 'rings') throw new Error('mission 1 starts with rings');
    const [x, y, z] = step.points[0]!;
    place(sim, x + 60, y, z - 10);
    run(sim, 1.5);
    expect(sim.ring).toBe(1);
    expect(sim.ringsHit).toBe(0);
    const [x2, y2, z2] = step.points[1]!;
    place(sim, x2, y2, z2 - 30);
    run(sim, 0.6);
    expect(sim.ringsHit).toBe(1);
    expect(sim.credits).toBeGreaterThan(0);
  });

  it('is shot at for flying high over the fjord', () => {
    const sim = airborne(4, 'difficult');
    place(sim, 0, 90, 640);
    run(sim, 0.5);
    expect(sim.seen).toBe(false);
    place(sim, 0, 260, 640);
    run(sim, 3, () => sim.threat() !== null);
    expect(sim.seen).toBe(true);
    expect(sim.threat()).not.toBeNull();
  });
});

describe('fighting', () => {
  it('hits what is in the sights and pays for it', () => {
    const sim = airborne(2);
    foeAhead(sim);
    sim.input.fire = true;
    run(sim, 6, () => sim.kills > 0);
    expect(sim.kills).toBe(1);
    expect(sim.credits).toBeGreaterThan(0);
  });

  it('fires by itself only with the automatic gun', () => {
    const sim = airborne(2);
    foeAhead(sim);
    run(sim, 0.5);
    expect(sim.shots.length).toBe(0);
    sim.input.autoGun = true;
    run(sim, 0.5);
    expect(sim.shots.length).toBeGreaterThan(0);
  });

  it('needs a lock before a missile leaves', () => {
    const sim = airborne(2);
    const foe = foeAhead(sim, 'fighter', 420);
    const full = sim.player.missiles;
    run(sim, 0.2);
    sim.fireMissile();
    expect(sim.player.missiles).toBe(full);
    run(sim, 1.2);
    expect(sim.target).toBe(foe);
    expect(sim.lock).toBe(1);
    sim.fireMissile();
    expect(sim.player.missiles).toBe(full - 1);
    run(sim, 5, () => foe.hp < foe.maxHp);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });

  it('sends the missiles of one salvo to different targets', () => {
    const sim = airborne(2, 'normal', {
      ...kit(),
      missile: MISSILES.find((m) => m.id === 'hydra')!,
    });
    const a = foeAhead(sim, 'fighter', 420);
    sim.foes.push({ ...a, id: 901, x: 60 }, { ...a, id: 902, x: -60 });
    run(sim, 1.2);
    sim.fireMissile();
    expect(new Set(sim.missiles.map((m) => m.foe)).size).toBe(3);
  });

  it('loads new missiles and flares by itself', () => {
    const sim = homeward();
    place(sim, 0, 300, 600);
    sim.player.missiles = 0;
    sim.dropFlares();
    expect(sim.player.flares).toBe(sim.lo.flareCap - 1);
    run(sim, sim.lo.flareReload + 0.5);
    expect(sim.player.missiles).toBeGreaterThan(0);
    expect(sim.player.flares).toBe(sim.lo.flareCap);
  });

  it('fools missiles with flares', () => {
    const chase = (flares: boolean) => {
      const sim = homeward();
      place(sim, 0, 300, 600);
      const [fx, , fz] = forward(sim.player);
      (sim as unknown as { incoming(x: number, y: number, z: number, d: number[]): void }).incoming(
        -fx * 200,
        300,
        600 - fz * 200,
        [fx, 0, fz],
      );
      run(sim, 0.4);
      if (flares) sim.dropFlares();
      run(sim, 8);
      return sim.player.hp / sim.lo.maxHp;
    };
    expect(chase(false)).toBeLessThan(1);
    expect(chase(true)).toBe(1);
  });

  it('lets fewer enemies attack at once on Easy than in Hell', () => {
    const attackers = (mode: Mode) => {
      const sim = airborne(7, mode, { ...kit(), maxHp: 1e6 });
      sim.player.hp = 1e6;
      place(sim, 350, 160, 1000);
      let most = 0;
      for (let i = 0; i < 12; i++) {
        run(sim, 1);
        most = Math.max(most, sim.foes.filter((f) => f.state === 'attack').length);
      }
      return most;
    };
    expect(attackers('easy')).toBe(1);
    expect(attackers('hell')).toBeGreaterThan(2);
  });

  it('loses the carrier when nobody stops the bombers', () => {
    const sim = airborne(3, 'normal', { ...kit(), maxHp: 1e6 });
    sim.player.hp = 1e6;
    for (let i = 0; i < 240 && sim.state === 'flying'; i++) {
      place(sim, 1500, 300, 600);
      run(sim, 1);
    }
    expect(sim.state).toBe('lost');
    expect(sim.cause).toContain('carrier');
  });

  it('says what shot the jet down, and the wreck comes down', () => {
    const sim = homeward();
    place(sim, 0, 200, 600);
    sim.hurt(1e6, 'Shot down by a fighter');
    expect(sim.state).toBe('dead');
    expect(sim.cause).toBe('Shot down by a fighter');
    run(sim, 12);
    expect(sim.player.y).toBeLessThanOrEqual(0.5);
    expect(sim.state).toBe('dead');
  });
});

describe('landing', () => {
  /** Flies the way home by hand, along the markers. */
  const approach = (sim: JetSim, brake = true) => {
    for (let i = 0; i < 60 * 90 && sim.state === 'flying'; i++) {
      const to = sim.guide()!;
      const stick = stickTo(sim.player, to.x, to.y, to.z);
      Object.assign(sim.input, { turn: stick.turn, climb: stick.climb, brake });
      sim.advanceTime(1 / 60);
    }
  };

  it('follows the markers down to the deck', () => {
    const sim = homeward();
    place(sim, 500, 200, 1200, 2);
    approach(sim);
    expect(sim.state).toBe('landed');
    expect(sim.grade).toBe('perfect');
    run(sim, 4);
    expect(sim.state).toBe('won');
    expect(sim.player.speed).toBe(0);
    expect(sim.player.z).toBeLessThan(CARRIER.bow);
    expect(sim.stars).toBe(3);
  });

  it('sends the jet around again when it is too fast', () => {
    const sim = homeward();
    place(sim, 0, 16, -120, 0, -0.05);
    sim.player.speed = 115;
    sim.input.boost = true;
    run(sim, 1.5);
    expect(sim.state).toBe('flying');
    expect(sim.message).toContain('Too fast');
  });

  it.each([1, 2, 4, 6, 8, 9])('mission %i: the autopilot lands from anywhere, for less', (n) => {
    for (const [x, z, yaw] of [
      [170, 2560, 0],
      [-900, 1900, 1],
      [1300, 200, -2],
      [0, -300, 0],
    ] as const) {
      const sim = homeward(n, 'hell');
      place(sim, x, sim.world.height(x, z) + 60, z, yaw);
      sim.toggleAutoland();
      run(sim, 150, () => sim.state !== 'flying');
      expect(sim.state, `from ${x},${z}: ${sim.cause}`).toBe('landed');
      expect(sim.grade).toBe('auto');
      expect(sim.stars).toBe(2);
    }
  });

  it('pays best for a perfect landing and for a harder mode', () => {
    const pay = (mode: Mode, auto: boolean, n = 2) => {
      const sim = homeward(n, mode);
      place(sim, 0, 120, -700);
      if (auto) sim.toggleAutoland();
      approach(sim);
      return sim.bonus;
    };
    expect(pay('easy', false)).toBeGreaterThan(pay('easy', true));
    expect(pay('hell', true)).toBeGreaterThan(pay('difficult', true));
    // The first flight has no enemies, so Hell is no harder there.
    expect(pay('hell', true, 1)).toBe(pay('easy', true, 1));
  });
});

describe('the hangar', () => {
  const rich = () => ({ ...emptySave(), credits: 1e6 });

  it('sells every jet, missile, paint and upgrade', () => {
    const save = rich();
    for (const j of JETS) expect(buyJet(save, j.id)).toBe(true);
    for (const m of MISSILES) expect(buyMissile(save, m.id)).toBe(true);
    for (const p of PAINTS) expect(buyPaint(save, p.id)).toBe(true);
    for (const u of UPGRADES) expect(buyUpgrade(save, u.id)).toBe(true);
    expect(upgradeMissile(save, 'thunder')).toBe(true);
    const cost =
      [...JETS, ...MISSILES, ...PAINTS].reduce((sum, d) => sum + d.cost, 0) +
      UPGRADES.reduce((sum, u) => sum + upgradeCost(u.id, 0), 0) +
      missileUpgradeCost('thunder', 1);
    expect(save.credits).toBe(1e6 - cost);
  });

  it('sells nothing on credit', () => {
    const save = emptySave();
    expect(buyJet(save, 'manta')).toBe(false);
    expect(buyMissile(save, 'hydra')).toBe(false);
    expect(buyPaint(save, 'gold')).toBe(false);
    expect(buyUpgrade(save, 'gun')).toBe(false);
    expect(save).toEqual(emptySave());
  });

  it('makes every upgrade count, without end', () => {
    const base = kit();
    const better = (up: Parameters<typeof kit>[1]) => kit('kestrel', up);
    expect(better({ engine: 5 }).boost).toBeGreaterThan(base.boost);
    expect(better({ agility: 5 }).turn).toBeGreaterThan(base.turn);
    expect(better({ armor: 5 }).maxHp).toBeGreaterThan(base.maxHp);
    expect(better({ gun: 5 }).gun).toBeGreaterThan(base.gun);
    expect(better({ rack: 5 }).missileCap).toBeGreaterThan(base.missileCap);
    expect(better({ rack: 5 }).missileReload).toBeLessThan(base.missileReload);
    expect(better({ radar: 5 }).lockTime).toBeLessThan(base.lockTime);
    expect(better({ flares: 5 }).flareReload).toBeLessThan(base.flareReload);
    expect(better({ bounty: 5 }).bounty).toBeGreaterThan(base.bounty);
    // Handling stays flyable however much is spent on it.
    expect(better({ agility: 500 }).turn).toBeLessThan(base.turn * 1.5);
    expect(better({ engine: 500 }).boost).toBeLessThan(base.boost * 1.6);
  });

  it('keeps everything between visits and survives a damaged save', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    const save = rich();
    buyJet(save, 'manta');
    buyMissile(save, 'hydra');
    buyPaint(save, 'arctic');
    buyUpgrade(save, 'radar');
    save.mode = 'hell';
    save.stars[3] = 2;
    save.unlocked = 4;
    save.invert = true;
    save.autoGun = false;
    writeSave(save, storage);
    expect(loadSave(storage)).toEqual(save);
    expect(saveLoadout(loadSave(storage)).jet.id).toBe('manta');

    store.set('jet.save', '{"credits":-5,"jets":["ufo"],"jet":"ufo","mode":"x","stars":{"2":9}}');
    const cleaned = loadSave(storage);
    expect(cleaned.credits).toBe(0);
    expect(cleaned.jets).toEqual(['kestrel']);
    expect(cleaned.jet).toBe('kestrel');
    expect(cleaned.mode).toBe('easy');
    expect(cleaned.stars[2]).toBe(3);
    store.set('jet.save', 'not json');
    expect(loadSave(storage)).toEqual(emptySave());
  });

  it('pays more for each harder mode', () => {
    const credits = MODES.map((m) => m.credits);
    expect(credits).toEqual([...credits].sort((a, b) => a - b));
    expect(new Set(credits).size).toBe(4);
  });
});
