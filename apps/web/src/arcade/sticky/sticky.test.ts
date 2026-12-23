import { describe, expect, it } from 'vitest';
import {
  COSTUMES,
  COSTUME_IDS,
  MAX_WEAPON_LEVEL,
  armoryCost,
  BOOSTERS,
  BOOSTER_LEVEL,
  BOOST_IDS,
  DIFFICULTY_INFO,
  ENEMIES,
  WEAPON_IDS,
  FORGE,
  RARITIES,
  STARTERS,
  STAT_BOOSTS,
  WEAPONS,
  baseStats,
  bossChunk,
  enemyLevelHp,
  weaponStats,
  forgeCost,
  xpForLevel,
  type Difficulty,
  type WeaponId,
  type Rarity,
  type StatId,
} from './content';
import {
  buyArmory,
  buyForge,
  emptySave,
  forgeComplete,
  loadSave,
  loadout,
  startingStats,
  toggleBench,
  wearCostume,
  writeSave,
} from './meta';
import {
  MAX_ENEMIES,
  MAX_PROJECTILES,
  REVIVE_TIME,
  World,
  type Enemy,
  type Fighter,
  type Treasure,
} from './world';

function world(seed = 7) {
  const w = new World({ seed, stats: baseStats() });
  w.viewR = 600;
  return w;
}

/** Runs the fight, auto-picking the first card whenever the game pauses for a choice. */
function run(w: World, seconds: number, invincible = false) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps && !w.dead; i++) {
    if (invincible) w.player.hp = w.stats.maxHp;
    if (w.choices) w.choose(0);
    if (w.treasure) w.claimTreasure();
    w.step();
  }
}

describe('sticky fight world', () => {
  it('starts with the Ancient Blade and full health', () => {
    const w = world();
    expect(w.weapons).toEqual([expect.objectContaining({ id: 'blade', level: 1 })]);
    expect(w.player.hp).toBe(100);
  });

  it('spawns a growing horde that the blade cuts down', () => {
    const w = world();
    run(w, 40, true);
    expect(w.enemyCount).toBeGreaterThan(10);
    expect(w.kills).toBeGreaterThan(10);
    expect(w.level).toBeGreaterThan(1);
  });

  it('never exceeds its caps and stays fast with a full horde', () => {
    const w = world(3);
    // Jump far into a run so spawning is at full pressure, and stay alive.
    w.t = 900;
    let worst = 0;
    let total = 0;
    let steps = 0;
    for (let i = 0; i < 60 * 25; i++) {
      w.player.hp = w.stats.maxHp;
      w.player.moveX = Math.cos(i / 90);
      w.player.moveY = Math.sin(i / 90);
      if (w.choices) w.choose(0);
      if (w.treasure) w.claimTreasure();
      const t0 = performance.now();
      w.step();
      const ms = performance.now() - t0;
      if (i > 60 * 5) {
        worst = Math.max(worst, ms);
        total += ms;
        steps++;
      }
      expect(w.enemyCount).toBeLessThanOrEqual(MAX_ENEMIES);
      expect(w.projectileCount).toBeLessThanOrEqual(MAX_PROJECTILES);
    }
    expect(w.enemyCount).toBeGreaterThan(MAX_ENEMIES * 0.8);
    // A frame at 60 fps has 16.7 ms; the simulation should use only a small part of it.
    expect(total / steps).toBeLessThan(6);
    expect(worst).toBeLessThan(60);
    // 1,500 steps of a full horde: allow the run itself more than the default 5 s on slow machines;
    // the per-step limits above are what guard the frame budget.
  }, 30_000);

  it('offers three level-up cards and applies the chosen one', () => {
    const w = world();
    w.gainXp(xpForLevel(1));
    w.step();
    expect(w.choices).toHaveLength(3);
    const pick = w.choices!.findIndex((c) => c.type === 'weapon' && c.isNew);
    const choice = w.choices![pick === -1 ? 0 : pick]!;
    w.choose(pick === -1 ? 0 : pick);
    expect(w.choices).toBeNull();
    if (choice.type === 'weapon') expect(w.weapons.some((x) => x.id === choice.id)).toBe(true);
  });

  it('upgrades power, speed, attack speed and number of hits', () => {
    const w = world();
    const before = { ...w.stats };
    w.apply({ type: 'stat', id: 'power', level: 1 });
    w.apply({ type: 'stat', id: 'speed', level: 1 });
    w.apply({ type: 'stat', id: 'haste', level: 1 });
    w.apply({ type: 'stat', id: 'multi', level: 1 });
    expect(w.stats.might).toBeGreaterThan(before.might);
    expect(w.stats.speed).toBeGreaterThan(before.speed);
    expect(w.stats.haste).toBeLessThan(before.haste);
    expect(w.stats.amount).toBe(1);
  });

  it('gives every weapon, power, boost and Forge upgrade a class', () => {
    const all = [...Object.values(WEAPONS), ...Object.values(STAT_BOOSTS), ...Object.values(FORGE)];
    for (const item of all) expect(RARITIES).toContain(item.rarity);
    // Every class is used by the weapons and powers.
    for (const r of RARITIES) expect(Object.values(WEAPONS).some((w) => w.rarity === r)).toBe(true);
  });

  it('offers Legendary weapons less often than Normal ones on a level-up', () => {
    const seen: Record<Rarity, number> = { normal: 0, rare: 0, epic: 0, legendary: 0 };
    const offered: Record<Rarity, number> = { normal: 0, rare: 0, epic: 0, legendary: 0 };
    for (let seed = 1; seed <= 600; seed++) {
      const w = world(seed);
      // Weapons the run starts with can't be offered as new, so count per offerable weapon.
      for (const def of Object.values(WEAPONS))
        if (!w.weapons.some((x) => x.id === def.id)) offered[def.rarity]++;
      for (const c of w.rollChoices())
        if (c.type === 'weapon' && c.isNew) seen[WEAPONS[c.id].rarity]++;
    }
    const rate = (r: Rarity) => seen[r] / offered[r];
    expect(rate('normal')).toBeGreaterThan(rate('rare'));
    expect(rate('rare')).toBeGreaterThan(rate('epic'));
    expect(rate('epic')).toBeGreaterThan(rate('legendary'));
    expect(seen.legendary).toBeGreaterThan(0);
  });

  it("a boss's chest favours Epic and Legendary finds", () => {
    const count = (boss: boolean) => {
      let high = 0;
      let low = 0;
      for (let seed = 1; seed <= 400; seed++) {
        const w = world(seed) as unknown as { rollTreasure(boss: boolean): Treasure };
        for (const c of w.rollTreasure(boss).rewards) {
          if (c.type !== 'weapon' || !c.isNew) continue;
          const r = WEAPONS[c.id].rarity;
          if (r === 'epic' || r === 'legendary') high++;
          else low++;
        }
      }
      return { high, low };
    };
    const boss = count(true);
    const plain = count(false);
    expect(boss.high).toBeGreaterThan(boss.low);
    expect(plain.low).toBeGreaterThan(plain.high);
  });

  it('Guardian Barrier blocks a hit, then recharges', () => {
    const w = new World({ seed: 3, stats: baseStats(), boosts: ['barrier'] });
    expect(w.player.barrier).toBe(1);
    w.hurtPlayer(30);
    expect(w.player.hp).toBe(w.stats.maxHp);
    expect(w.player.barrier).toBe(0);
    w.player.inv = 0;
    w.hurtPlayer(30);
    expect(w.player.hp).toBeLessThan(w.stats.maxHp);
    for (let i = 0; i < 60 * 10.5; i++) {
      w.player.hp = w.stats.maxHp;
      w.step();
    }
    expect(w.player.barrier).toBe(1);
  });

  it('Evasion can dodge every hit', () => {
    const stats = baseStats();
    stats.dodge = 1;
    const w = new World({ seed: 3, stats });
    w.hurtPlayer(50);
    expect(w.player.hp).toBe(stats.maxHp);
  });

  /** One enemy shot heading straight at the player from `distance` away. */
  function shotAt(w: World, distance: number) {
    const p = w.player;
    return w.fireProjectile('spit', p.x + distance, p.y - 16, -260, 0, 3, 20, 1, 7, 0, '#2ee6a6')!;
  }

  it('Deflector zaps enemy shots before they reach the player', () => {
    const w = new World({ seed: 3, stats: baseStats(), boosts: ['deflector'] });
    w.viewR = 600;
    shotAt(w, 90);
    for (let i = 0; i < 30; i++) w.step();
    expect(w.player.hp).toBe(w.stats.maxHp);
    expect(w.projectileCount).toBe(0);
  });

  it("Mirror Ward bounces enemy shots back as the player's own", () => {
    const stats = baseStats();
    stats.reflect = 1;
    const w = new World({ seed: 3, stats });
    w.viewR = 600;
    const shot = shotAt(w, 30);
    for (let i = 0; i < 10; i++) w.step();
    expect(w.player.hp).toBe(stats.maxHp);
    expect(shot.kind).toBe('bullet');
    expect(shot.vx).toBeGreaterThan(0);
  });

  it('offers the four defensive skills on level-ups, each with a class', () => {
    const defence: StatId[] = ['evasion', 'barrier', 'deflector', 'mirror'];
    expect(defence.map((id) => STAT_BOOSTS[id].rarity)).toEqual(RARITIES);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 300; seed++)
      for (const c of world(seed).rollChoices()) if (c.type === 'stat') seen.add(c.id);
    for (const id of defence) expect(seen).toContain(id);
  });

  it('harder modes make tougher enemies, pay more gold and find rarer loot', () => {
    const hp = (difficulty: Difficulty) => {
      const w = new World({ seed: 1, stats: baseStats(), difficulty });
      return w.spawnEnemy('grunt', 300, 0)!.maxHp;
    };
    expect(hp('easy')).toBeLessThan(hp('normal'));
    expect(hp('normal')).toBeLessThan(hp('difficult'));
    expect(hp('difficult')).toBeLessThan(hp('hell'));
    const gold = (['easy', 'normal', 'difficult', 'hell'] as const).map(
      (d) => DIFFICULTY_INFO[d].gold,
    );
    expect([...gold].sort((a, b) => a - b)).toEqual(gold);

    const legendary = (difficulty: Difficulty) => {
      let n = 0;
      for (let seed = 1; seed <= 400; seed++) {
        const w = new World({ seed, stats: baseStats(), difficulty });
        for (const c of w.rollChoices()) {
          const r =
            c.type === 'weapon'
              ? WEAPONS[c.id].rarity
              : c.type === 'stat'
                ? STAT_BOOSTS[c.id].rarity
                : null;
          if (r === 'legendary') n++;
        }
      }
      return n;
    };
    expect(legendary('hell')).toBeGreaterThan(legendary('easy'));
  });

  it('an elite drops a treasure chest with a weapon or power', () => {
    const w = world();
    const e = w.spawnEnemy('grunt', 300, 0, true)!;
    w.step();
    w.hitEnemy(e, 1e9, 0, 0, 0);
    expect(w.chests).toHaveLength(1);
    w.player.x = w.chests[0]!.x;
    w.player.y = w.chests[0]!.y;
    w.step();
    expect(w.treasure?.rewards.length).toBe(1);
    const goldBefore = w.gold;
    const weaponsBefore = w.weapons.length;
    w.claimTreasure();
    expect(w.gold).toBeGreaterThan(goldBefore);
    expect(w.weapons.length + w.weapons.reduce((s, x) => s + x.level, 0)).toBeGreaterThanOrEqual(
      weaponsBefore + 1,
    );
  });

  it('every weapon fires without errors and hurts enemies', () => {
    for (const id of WEAPON_IDS) {
      // Collecting skills gather points instead of hurting; they have their own tests.
      if (WEAPONS[id].tags.includes('loot')) continue;
      const w = world(11);
      w.weapons = [{ id, level: 5, timer: 0, alt: 0 }];
      for (let i = 0; i < 30; i++) {
        const a = (i / 30) * Math.PI * 2;
        w.spawnEnemy('brute', Math.cos(a) * 90, Math.sin(a) * 90)!.spawnT = 0;
      }
      const hp = () => {
        let sum = 0;
        for (let i = 0; i < w.enemyCount; i++) sum += Math.max(0, w.enemies[i]!.hp);
        return sum;
      };
      const before = hp();
      run(w, 3, true);
      expect(hp(), id).toBeLessThan(before);
    }
  });

  /** A world with only this skill, and enemies standing still around the player. */
  function skillWorld(id: WeaponId) {
    const w = world(13);
    w.weapons = [{ id, level: 3, timer: 0, alt: 0 }];
    w.viewR = 600;
    return w;
  }

  it('tags area and crowd-control skills, including the six new ones', () => {
    for (const def of Object.values(WEAPONS)) expect(Array.isArray(def.tags)).toBe(true);
    expect(WEAPONS.quake.tags).toEqual(['aoe', 'cc']);
    expect(WEAPONS.iceprison.tags).toContain('cc');
    expect(WEAPONS.meteor.tags).toContain('aoe');
    expect(WEAPONS.timewarp.tags).toContain('cc');
    expect(WEAPONS.prism.tags).toContain('aoe');
    expect(STAT_BOOSTS.barrier.tags).toEqual(['def']);
    for (const id of ['nuke', 'tsunami', 'voidcut'] as const)
      expect(WEAPONS[id].tags).toContain('kill');
  });

  it('Earthshaker stuns everyone around the player', () => {
    const w = skillWorld('quake');
    const e = w.spawnEnemy('brute', 80, 0)!;
    e.spawnT = 0;
    w.step();
    expect(e.stun).toBeGreaterThan(0);
    expect(e.frozen).toBe(false);
  });

  it('Ice Prison freezes enemies so they stop moving and shooting', () => {
    const w = skillWorld('iceprison');
    const e = w.spawnEnemy('spitter', 260, 0)!;
    e.spawnT = 0;
    e.hp = e.maxHp = 1e6;
    w.step();
    expect(e.frozen).toBe(true);
    const x = e.x;
    e.shootCd = 0;
    for (let i = 0; i < 40; i++) w.step();
    expect(e.x).toBeCloseTo(x, 0);
    expect(w.projectileCount).toBe(0);
  });

  it('Time Warp slows enemies and their shots inside the field', () => {
    const moved = (warp: boolean) => {
      const w = warp ? skillWorld('timewarp') : world(13);
      if (!warp) w.weapons = [];
      const e = w.spawnEnemy('grunt', 120, 0)!;
      e.spawnT = 0;
      e.hp = e.maxHp = 1e6;
      const shot = w.fireProjectile('spit', 120, -16, -100, 0, 3, 1, 1, 7, 0, '#0f0')!;
      w.step();
      const ex = e.x;
      const sx = shot.x;
      for (let i = 0; i < 20; i++) w.step();
      return { enemy: ex - e.x, shot: sx - shot.x };
    };
    const slow = moved(true);
    const normal = moved(false);
    expect(slow.enemy).toBeLessThan(normal.enemy * 0.5);
    expect(slow.shot).toBeLessThan(normal.shot * 0.5);
  });

  it('Meteor Storm marks a spot, then blasts it and leaves it burning', () => {
    const w = skillWorld('meteor');
    const e = w.spawnEnemy('brute', 200, 0)!;
    e.spawnT = 0;
    e.hp = e.maxHp = 1e6;
    w.step();
    expect(w.meteors.length).toBeGreaterThan(0);
    expect(e.hp).toBe(1e6);
    for (let i = 0; i < 90; i++) w.step();
    expect(e.hp).toBeLessThan(1e6);
    expect(w.burns.length).toBeGreaterThan(0);
  });

  it('Prism Beam sweeps beams around the player that burn what they touch', () => {
    const w = skillWorld('prism');
    const e = w.spawnEnemy('brute', 150, 0)!;
    e.spawnT = 0;
    e.hp = e.maxHp = 1e6;
    for (let i = 0; i < 300; i++) {
      e.x = 150;
      e.y = 0;
      w.step();
    }
    expect(w.fighters[0]!.beams.length).toBe(3);
    expect(e.hp).toBeLessThan(1e6);
  });

  it('Phantom Blades hunt enemies down', () => {
    const w = skillWorld('phantom');
    const e = w.spawnEnemy('brute', -250, 120)!;
    e.spawnT = 0;
    e.hp = e.maxHp = 1e6;
    for (let i = 0; i < 90; i++) {
      e.x = -250;
      e.y = 120;
      w.step();
    }
    expect(e.hp).toBeLessThan(1e6);
  });

  it('can start with any melee weapon instead of the blade', () => {
    for (const starter of STARTERS) {
      const w = new World({ seed: 2, stats: baseStats(), starter });
      expect(w.weapons.map((x) => x.id)).toEqual([starter]);
      expect(w.player.held).toBe(starter);
      expect(WEAPONS[starter].tags).toContain('melee');
    }
    // Only melee weapons can start a run.
    const w = new World({ seed: 2, stats: baseStats(), starter: 'nuke' });
    expect(w.weapons.map((x) => x.id)).toEqual(['blade']);
  });

  /** Whether an enemy has died; its pooled slot may already hold a new spawn. */
  function dead(e: Enemy, uid: number) {
    return e.dead || e.uid !== uid;
  }

  it('Nuclear Strike lands after a warning and wipes out everything in the blast', () => {
    const w = skillWorld('nuke');
    const grunts = [0, 1, 2, 3, 4, 5].map((i) => {
      const e = w.spawnEnemy('brute', 200 + i * 12, 30)!;
      e.spawnT = 0;
      e.hp = e.maxHp = 1e9;
      return [e, e.uid] as const;
    });
    const elite = w.spawnEnemy('grunt', 230, -20, true)!;
    elite.hp = elite.maxHp = 1e9;
    const eliteUid = elite.uid;
    const boss = w.spawnEnemy('boss', 260, 10)!;
    w.step();
    expect(w.strikes.length).toBe(1);
    expect(grunts.every(([e, uid]) => !dead(e, uid))).toBe(true);
    for (let i = 0; i < 120; i++) w.step();
    expect(grunts.every(([e, uid]) => dead(e, uid))).toBe(true);
    expect(dead(elite, eliteUid)).toBe(true);
    // Bosses survive but lose a big chunk.
    expect(boss.dead).toBe(false);
    expect(boss.hp / boss.maxHp).toBeCloseTo(1 - bossChunk(3), 2);
  });

  it('Tsunami sweeps the field and washes away enemies far from the player', () => {
    const w = skillWorld('tsunami');
    const far = [-500, -300, 300, 500].map((x) => {
      const e = w.spawnEnemy('brute', x, 0)!;
      e.spawnT = 0;
      e.hp = e.maxHp = 1e9;
      e.speed = 0;
      return [e, e.uid] as const;
    });
    for (let i = 0; i < 60 * 3; i++) {
      w.player.hp = w.stats.maxHp;
      w.step();
    }
    expect(far.filter(([e, uid]) => dead(e, uid)).length).toBeGreaterThanOrEqual(2);
  });

  it('Void Cut kills what is on its line and spares the rest', () => {
    const w = skillWorld('voidcut');
    const target = w.spawnEnemy('brute', 250, 0)!;
    target.hp = target.maxHp = 1e9;
    target.speed = 0;
    const targetUid = target.uid;
    w.step();
    expect(w.strikes[0]?.kind).toBe('voidcut');
    const cut = w.strikes[0]!;
    // One enemy right on the line, one far off it.
    const on = w.spawnEnemy(
      'brute',
      cut.x + Math.cos(cut.angle) * 300,
      cut.y + Math.sin(cut.angle) * 300,
    )!;
    const off = w.spawnEnemy(
      'brute',
      cut.x - Math.sin(cut.angle) * 300,
      cut.y + Math.cos(cut.angle) * 300,
    )!;
    for (const e of [on, off]) {
      e.hp = e.maxHp = 1e9;
      e.speed = 0;
      e.spawnT = 0;
    }
    const onUid = on.uid;
    const offUid = off.uid;
    for (let i = 0; i < 40; i++) w.step();
    expect(dead(target, targetUid)).toBe(true);
    expect(dead(on, onUid)).toBe(true);
    expect(dead(off, offUid)).toBe(false);
  });

  it('the player falls when overwhelmed, and Second Life revives once', () => {
    const w = new World({ seed: 5, stats: baseStats(), revive: true });
    w.weapons = [];
    w.hurtPlayer(1000);
    expect(w.dead).toBe(false);
    expect(w.revived).toBe(true);
    w.player.inv = 0;
    w.hurtPlayer(1000);
    expect(w.dead).toBe(true);
  });
});

describe('sticky fight late game', () => {
  /** Kinds that walked onto the field while the world ran. */
  function kindsSeen(w: World, seconds: number) {
    const seen = new Set<string>();
    for (let i = 0; i < seconds * 60; i++) {
      w.player.hp = w.stats.maxHp;
      if (w.choices) w.choose(0);
      if (w.treasure) w.claimTreasure();
      w.step();
      for (let k = 0; k < w.enemyCount; k++) seen.add(w.enemies[k]!.kind);
    }
    return seen;
  }

  it('zombies, soldiers, samurai and tanks only come after level 30', () => {
    const early = world(21);
    early.weapons = [];
    early.t = 600;
    early.level = 29;
    const before = kindsSeen(early, 8);
    for (const k of ['zombie', 'soldier', 'samurai', 'tank']) expect(before.has(k), k).toBe(false);

    const late = world(21);
    late.weapons = [];
    late.t = 600;
    late.level = 40;
    const after = kindsSeen(late, 2);
    for (const k of ['zombie', 'soldier', 'samurai', 'tank']) expect(after.has(k), k).toBe(true);
    expect(late.texts.some((t) => t.label === 'Tanks incoming!')).toBe(true);
  });

  it('each new kind unlocks at its own level', () => {
    expect(ENEMIES.zombie.level).toBe(30);
    expect(ENEMIES.soldier.level).toBe(33);
    expect(ENEMIES.samurai.level).toBe(36);
    expect(ENEMIES.tank.level).toBe(40);
    const w = world(22);
    w.weapons = [];
    w.t = 600;
    w.level = 34;
    const seen = kindsSeen(w, 2);
    expect(seen.has('soldier')).toBe(true);
    expect(seen.has('samurai')).toBe(false);
    expect(seen.has('tank')).toBe(false);
  });

  it('enemies get tougher with every player level', () => {
    expect(enemyLevelHp(1)).toBe(1);
    expect(enemyLevelHp(50)).toBeGreaterThan(enemyLevelHp(30) + 0.5);
    const a = world(23);
    const b = world(23);
    b.level = 50;
    const weak = a.spawnEnemy('grunt', 300, 0)!;
    const strong = b.spawnEnemy('grunt', 300, 0)!;
    expect(strong.maxHp).toBeGreaterThan(weak.maxHp * 2);
    expect(strong.damage).toBeGreaterThan(weak.damage);
  });

  it('soldiers shoot the player with rifles', () => {
    const w = world(24);
    w.weapons = [];
    w.level = 33;
    const e = w.spawnEnemy('soldier', 280, 0)!;
    e.spawnT = 0;
    e.shootCd = 0;
    let shots = 0;
    for (let i = 0; i < 60; i++) {
      w.step();
      for (let k = 0; k < w.projectileCount; k++) if (w.projectiles[k]!.kind === 'shot') shots++;
    }
    expect(shots).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) w.step();
    expect(w.player.hp).toBeLessThan(w.stats.maxHp);
  });

  it('a tank shell bursts where the player stood', () => {
    const w = world(25);
    w.weapons = [];
    const e = w.spawnEnemy('tank', 400, 0)!;
    e.spawnT = 0;
    e.shootCd = 0;
    w.step();
    expect(w.projectiles.slice(0, w.projectileCount).some((p) => p.kind === 'shell')).toBe(true);
    for (let i = 0; i < 120; i++) w.step();
    expect(w.player.hp).toBeLessThan(w.stats.maxHp);
  });

  it('some zombies get back up once', () => {
    const w = world(26);
    w.weapons = [];
    let rose = 0;
    for (let i = 0; i < 40; i++) {
      const e = w.spawnEnemy('zombie', 300 + i * 3, 200)!;
      e.spawnT = 0;
      w.hitEnemy(e, 1e6, 0, 0, 0, false);
      if (!e.dead) {
        rose++;
        w.hitEnemy(e, 1e6, 0, 0, 0, false);
        expect(e.dead).toBe(true);
      }
    }
    expect(rose).toBeGreaterThan(3);
    expect(rose).toBeLessThan(30);
  });

  it('boosters fill the cards once there is nothing left to learn', () => {
    const w = world(27);
    expect(w.rollChoices().some((c) => c.type === 'boost')).toBe(false);
    w.level = 60;
    // Every skill at max level, every stat maxed.
    w.weapons = WEAPON_IDS.map((id) => ({ id, level: 5, timer: 9, alt: 0 }));
    for (const id of Object.keys(STAT_BOOSTS) as StatId[]) w.statLevels[id] = STAT_BOOSTS[id].max;
    for (let r = 0; r < 20; r++) {
      const cards = w.rollChoices();
      expect(cards).toHaveLength(3);
      for (const c of cards) expect(c.type).toBe('boost');
    }
  });

  it('boosters turn up from level ten and stack forever', () => {
    const w = world(28);
    w.level = BOOSTER_LEVEL;
    let seen = false;
    for (let r = 0; r < 60 && !seen; r++) seen = w.rollChoices().some((c) => c.type === 'boost');
    expect(seen).toBe(true);
    const gold = w.gold;
    for (let k = 0; k < 4; k++) w.apply({ type: 'boost', id: 'money', level: k + 1 });
    expect(w.boostLevels.money).toBe(4);
    expect(w.gold).toBe(gold + 120);
    expect(w.stats.greed).toBeCloseTo(1.8);
    w.apply({ type: 'boost', id: 'xp', level: 1 });
    expect(w.stats.growth).toBeCloseTo(1.2);
    const hp = w.stats.maxHp;
    w.apply({ type: 'boost', id: 'health', level: 1 });
    expect(w.stats.maxHp).toBe(hp + 25);
    for (const id of BOOST_IDS) expect(BOOSTERS[id].name).toMatch(/Booster$/);
  });

  it('the Level Booster makes gems worth more energy', () => {
    const a = world(29);
    const b = world(29);
    b.apply({ type: 'boost', id: 'xp', level: 1 });
    b.apply({ type: 'boost', id: 'xp', level: 2 });
    for (const w of [a, b]) {
      w.weapons = [];
      w.dropGem(w.player.x, w.player.y, 3);
      w.step();
    }
    expect(b.xp).toBeGreaterThan(a.xp);
  });

  it('lists every skill to choose from, and any of them can be taken', () => {
    const w = world(30);
    w.gainXp(w.xpNeeded);
    w.step();
    expect(w.choices).not.toBeNull();
    const all = w.allChoices();
    const fresh = all.filter((c) => c.type === 'weapon' && c.isNew);
    expect(fresh).toHaveLength(WEAPON_IDS.length - 1);
    expect(all.some((c) => c.type === 'stat')).toBe(true);
    const laser = all.find((c) => c.type === 'weapon' && c.id === 'laser')!;
    w.chooseAny(laser);
    expect(w.choices).toBeNull();
    expect(w.weapons.map((x) => x.id)).toContain('laser');
  });

  it('has no cap on how many skills a run can hold', () => {
    const w = world(31);
    for (const id of WEAPON_IDS)
      if (!w.weapons.some((x) => x.id === id))
        w.apply({ type: 'weapon', id, level: 1, isNew: true });
    expect(w.weapons.length).toBe(WEAPON_IDS.length);
    expect(w.weapons.length).toBeGreaterThan(6);
    run(w, 2, true);
    expect(w.dead).toBe(false);
  });
});

describe('sticky fight forge', () => {
  it('buys upgrades with gold and applies them to the next run', () => {
    const save = emptySave();
    save.gold = 1000;
    expect(buyForge(save, 'might')).toBe(true);
    expect(save.forge.might).toBe(1);
    expect(save.gold).toBe(1000 - forgeCost('might', 0));
    expect(startingStats(save).might).toBeCloseTo(1.08);
    save.gold = 0;
    expect(buyForge(save, 'might')).toBe(false);
  });

  it('caps each upgrade at its max level', () => {
    const save = emptySave();
    save.gold = 1e9;
    for (let i = 0; i < 10; i++) buyForge(save, 'revive');
    expect(save.forge.revive).toBe(FORGE.revive.max);
  });

  it('saves and loads, ignoring damaged data', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    const save = emptySave();
    save.gold = 42;
    save.forge.greed = 2;
    writeSave(save, storage);
    expect(loadSave(storage)).toEqual(save);
    save.starter = 'katana';
    save.difficulty = 'hell';
    save.best.hell = { time: 300, kills: 900 };
    writeSave(save, storage);
    expect(loadSave(storage)).toEqual(save);
    // A save from before modes: its best counts as Normal.
    store.set('sticky.save', JSON.stringify({ gold: 5, bestTime: 120, bestKills: 80 }));
    const old = loadSave(storage);
    expect(old.best.normal).toEqual({ time: 120, kills: 80 });
    expect(old.best.hell).toEqual({ time: 0, kills: 0 });
    expect(old.difficulty).toBe('normal');
    expect(old.starter).toBe('blade');
    store.set('sticky.save', JSON.stringify({ starter: 'nuke' }));
    expect(loadSave(storage).starter).toBe('blade');
    store.set('sticky.save', '{not json');
    expect(loadSave(storage)).toEqual(emptySave());
  });
});

describe('sticky fight wardrobe and armory', () => {
  it('buys a costume with gold, wears it, and switches back for free', () => {
    const save = emptySave();
    expect(save.costume).toBe('classic');
    expect(wearCostume(save, 'ninja')).toBe(false);
    save.gold = COSTUMES.ninja.cost + 10;
    expect(wearCostume(save, 'ninja')).toBe(true);
    expect(save.gold).toBe(10);
    expect(save.costume).toBe('ninja');
    expect(wearCostume(save, 'classic')).toBe(true);
    expect(wearCostume(save, 'ninja')).toBe(true);
    expect(save.gold).toBe(10);
    expect(save.costumes).toEqual(['classic', 'ninja']);
  });

  it('has costumes from cheap to legendary, each with a look', () => {
    expect(COSTUME_IDS.length).toBeGreaterThanOrEqual(12);
    expect(COSTUMES.classic.cost).toBe(0);
    for (const id of COSTUME_IDS) {
      const c = COSTUMES[id];
      expect(c.name.length, id).toBeGreaterThan(0);
      expect(RARITIES).toContain(c.rarity);
    }
    expect(COSTUME_IDS.some((id) => COSTUMES[id].rarity === 'legendary')).toBe(true);
  });

  it('knows when every Forge upgrade is bought', () => {
    const save = emptySave();
    expect(forgeComplete(save)).toBe(false);
    save.gold = 1e9;
    for (const id of Object.keys(FORGE) as (keyof typeof FORGE)[]) while (buyForge(save, id));
    expect(forgeComplete(save)).toBe(true);
  });

  it('buys skills in the Armory and upgrades their starting level', () => {
    const save = emptySave();
    save.gold = 100;
    expect(buyArmory(save, 'laser')).toBe(false);
    save.gold = 1e6;
    expect(buyArmory(save, 'laser')).toBe(true);
    expect(save.gold).toBe(1e6 - armoryCost('laser', 0));
    expect(armoryCost('laser', 1)).toBeGreaterThan(armoryCost('laser', 0));
    expect(armoryCost('laser', 0)).toBeGreaterThan(armoryCost('glaive', 0));
    for (let i = 0; i < 10; i++) buyArmory(save, 'laser');
    expect(save.armory.laser).toBe(MAX_WEAPON_LEVEL);
    buyArmory(save, 'pistol');
    expect(loadout(save)).toEqual([
      { id: 'pistol', level: 1 },
      { id: 'laser', level: 5 },
    ]);
    toggleBench(save, 'laser');
    expect(loadout(save)).toEqual([{ id: 'pistol', level: 1 }]);
    toggleBench(save, 'laser');
    expect(loadout(save)).toHaveLength(2);
  });

  it('starts a run with every Armory skill at its level', () => {
    const w = new World({
      seed: 3,
      stats: baseStats(),
      starter: 'katana',
      loadout: [
        { id: 'katana', level: 4 },
        { id: 'laser', level: 2 },
        { id: 'mines', level: 5 },
      ],
    });
    expect(w.weapons.map((x) => [x.id, x.level])).toEqual([
      ['katana', 4],
      ['laser', 2],
      ['mines', 5],
    ]);
  });

  it('keeps costumes and Armory skills in the save', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    const save = emptySave();
    save.gold = 1e6;
    wearCostume(save, 'king');
    buyArmory(save, 'flask');
    buyArmory(save, 'flask');
    buyArmory(save, 'orbs');
    toggleBench(save, 'orbs');
    writeSave(save, storage);
    expect(loadSave(storage)).toEqual(save);
    // Unknown or unbought entries are dropped.
    store.set(
      'sticky.save',
      JSON.stringify({
        costumes: ['bogus', 'king'],
        costume: 'golden',
        armory: { nope: 3, laser: 99 },
        benched: ['pistol'],
      }),
    );
    const loaded = loadSave(storage);
    expect(loaded.costumes).toEqual(['classic', 'king']);
    expect(loaded.costume).toBe('classic');
    expect(loaded.armory).toEqual({ laser: MAX_WEAPON_LEVEL });
    expect(loaded.benched).toEqual([]);
  });
});

describe('sticky fight Magnet Pulse', () => {
  /** Gems and a coin scattered far outside the normal pickup range, and nobody around. */
  function field(level: number) {
    const w = world(50);
    w.weapons = [{ id: 'magnetpulse', level, timer: 0, alt: 0 }];
    for (const [x, y] of [
      [500, 0],
      [-900, 300],
      [0, -1500],
    ] as const)
      w.dropGem(x, y, 1);
    return w;
  }
  const tick = (w: World, seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      w.player.hp = w.stats.maxHp;
      w.choices = null;
      w.step();
    }
  };
  const near = (w: World) => w.drops.slice(0, w.dropCount).filter((d) => !d.pulled).length;

  it('collects every gem on the field without moving', () => {
    const w = field(1);
    tick(w, 4);
    expect(w.xp + (w.level - 1) * 1000).toBeGreaterThanOrEqual(3);
    // The same field without the skill: the gems stay where they fell.
    const plain = field(1);
    plain.weapons = [];
    tick(plain, 4);
    expect(plain.xp).toBe(0);
    expect(plain.dropCount).toBeGreaterThanOrEqual(3);
  });

  it('pulses again and again after its delay, for as long as the run lasts', () => {
    const w = field(1);
    tick(w, 1);
    // Dropped after the first pulse: waits for the next one, eight seconds on.
    w.dropGem(700, 0, 1);
    tick(w, 5);
    expect(near(w)).toBeGreaterThanOrEqual(1);
    for (let round = 0; round < 3; round++) {
      const pulses = () => w.fx.filter((f) => f.kind === 'magnet').length;
      let seen = false;
      for (let i = 0; i < 60 * 8.5 && !seen; i++) {
        tick(w, 1 / 60);
        seen = pulses() > 0;
      }
      expect(seen, `round ${round}`).toBe(true);
      tick(w, 1);
    }
  });

  it('waits less with every upgrade', () => {
    const waits = [1, 2, 3, 4, 5].map((l) => weaponStats('magnetpulse', l).cooldown);
    expect(waits).toEqual([8, 7, 6, 5, 4]);
  });

  it('can be offered on level-ups and bought in the Armory', () => {
    const w = world(51);
    expect(w.allChoices().some((c) => c.type === 'weapon' && c.id === 'magnetpulse')).toBe(true);
    const save = emptySave();
    save.gold = armoryCost('magnetpulse', 0);
    expect(buyArmory(save, 'magnetpulse')).toBe(true);
    expect(loadout(save)).toEqual([{ id: 'magnetpulse', level: 1 }]);
  });
});

describe('sticky fight death', () => {
  it('names what landed the killing blow', () => {
    const w = world(40);
    w.weapons = [];
    w.player.hp = 1;
    const e = w.spawnEnemy('samurai', 0, 0)!;
    w.hurtPlayer(500, { kind: 'samurai', x: 20, y: 0, enemy: e });
    expect(w.dead).toBe(true);
    expect(w.killer?.cause).toBe('Slashed by a Samurai');
    expect(w.fighters[0]!.downDir).toBe(-1);

    const s = world(41);
    s.player.hp = 1;
    s.hurtPlayer(500, { kind: 'soldier', x: -30, y: 0 }, true);
    expect(s.killer?.cause).toBe('Shot by a Soldier');
    expect(s.fighters[0]!.downDir).toBe(1);
  });

  it('a soldier really can shoot the fighter dead, and the cause says so', () => {
    const w = world(42);
    w.weapons = [];
    w.player.hp = 1;
    const e = w.spawnEnemy('soldier', 280, 0)!;
    e.spawnT = 0;
    e.shootCd = 0;
    for (let i = 0; i < 240 && !w.dead; i++) w.step();
    expect(w.dead).toBe(true);
    expect(w.killer?.cause).toBe('Shot by a Soldier');
  });

  it('after the fatal hit the fight plays on slowly, with nothing new spawning', () => {
    const w = world(43);
    w.weapons = [];
    for (let i = 0; i < 20; i++) w.spawnEnemy('grunt', 200 + i * 10, 100)!.spawnT = 0;
    w.player.hp = 1;
    w.hurtPlayer(500);
    expect(w.killer?.cause).toBe('Overwhelmed by the horde');
    const count = w.enemyCount;
    const x = w.enemies[0]!.x;
    const t = w.t;
    w.step();
    expect(w.t).toBe(t);
    for (let i = 0; i < 30; i++) w.stepDeath(1 / 60);
    expect(w.deathT).toBeCloseTo(0.5);
    expect(w.enemies[0]!.x).not.toBe(x);
    expect(w.enemyCount).toBe(count);
    expect(w.t).toBe(t);
  });
});

describe('sticky fight co-op', () => {
  /** Two fighters 90 apart, unarmed unless a test arms them. */
  function pair(seed = 60, options: { revive?: boolean } = {}) {
    const w = new World({
      seed,
      stats: baseStats(),
      starter: 'blade',
      partner: { starter: 'katana' },
      ...options,
    });
    w.viewR = 600;
    const [one, two] = w.fighters as [Fighter, Fighter];
    return { w, one, two };
  }
  const disarm = (w: World) => w.fighters.forEach((f) => (f.weapons = []));
  /** Steps with nobody spawning in, so only what the test placed is on the field. */
  function quiet(w: World, seconds: number, each: () => void = () => {}) {
    for (let i = 0; i < Math.round(seconds * 60) && !w.dead; i++) {
      for (let k = w.enemyCount - 1; k >= 0; k--)
        if (!placed.has(w.enemies[k]!.uid)) w.enemies[k]!.dead = true;
      each();
      while (w.choices) w.choose(0);
      w.step();
    }
  }
  const placed = new Set<number>();
  function put(w: World, kind: 'grunt' | 'brute', x: number, y: number) {
    const e = w.spawnEnemy(kind, x, y)!;
    e.spawnT = 0;
    placed.add(e.uid);
    return e;
  }
  /** Knocks a fighter out with a real hit. */
  function knockOut(w: World, f: Fighter) {
    f.player.hp = 1;
    f.player.inv = 0;
    const e = put(w, 'brute', f.player.x + 5, f.player.y);
    e.atk = 0;
    w.step();
    e.dead = true;
  }

  it('gives each player their own weapon, stats and skills', () => {
    const { w, one, two } = pair();
    expect(w.coop).toBe(true);
    expect(one.weapons.map((x) => x.id)).toEqual(['blade']);
    expect(two.weapons.map((x) => x.id)).toEqual(['katana']);
    expect(one.stats).not.toBe(two.stats);
    expect(new World({ seed: 1, stats: baseStats() }).fighters).toHaveLength(1);
  });

  it('moves and dashes each fighter on their own', () => {
    const { w, one, two } = pair();
    one.player.moveX = -1;
    two.player.moveY = 1;
    const y = two.player.y;
    for (let i = 0; i < 30; i++) w.step();
    expect(one.player.x).toBeLessThan(-80);
    expect(two.player.x).toBe(45);
    expect(two.player.y).toBeGreaterThan(y + 30);
    expect(w.dash(1)).toBe(true);
    expect(two.player.dashCd).toBeGreaterThan(0);
    expect(one.player.dashCd).toBe(0);
  });

  it('keeps both on the shared screen', () => {
    const { w, one, two } = pair();
    w.leashX = 300;
    w.leashY = 200;
    disarm(w);
    one.player.moveX = -1;
    two.player.moveX = 1;
    two.player.moveY = 1;
    quiet(w, 5);
    expect(two.player.x - one.player.x).toBeLessThanOrEqual(300.001);
    expect(two.player.x - one.player.x).toBeGreaterThan(290);
    expect(two.player.y - one.player.y).toBeLessThanOrEqual(200.001);
  });

  it('sends each enemy after the closest player', () => {
    const { w } = pair();
    disarm(w);
    const left = put(w, 'grunt', -300, 0);
    const right = put(w, 'grunt', 300, 0);
    expect(w.target(-300, 0).index).toBe(0);
    expect(w.target(300, 0).index).toBe(1);
    quiet(w, 0.5);
    expect(left.x).toBeGreaterThan(-300);
    expect(right.x).toBeLessThan(300);
  });

  it('a fallen player is helped up by their partner', () => {
    const { w, one, two } = pair();
    disarm(w);
    knockOut(w, two);
    expect(two.down).toBe(true);
    expect(w.dead).toBe(false);
    expect(w.target(two.player.x, two.player.y).index).toBe(0);
    // Too far away: nothing happens, however long it takes.
    one.player.x = two.player.x - 300;
    quiet(w, 4);
    expect(two.down).toBe(true);
    expect(two.reviveT).toBe(0);
    one.player.x = two.player.x - 40;
    quiet(w, REVIVE_TIME * 0.6);
    expect(two.down).toBe(true);
    quiet(w, REVIVE_TIME * 0.5);
    expect(two.down).toBe(false);
    expect(two.player.hp).toBe(two.stats.maxHp * 0.5);
  });

  it('ends only when both are down', () => {
    const { w, one, two } = pair();
    disarm(w);
    knockOut(w, one);
    expect(w.dead).toBe(false);
    knockOut(w, two);
    expect(w.dead).toBe(true);
    expect(w.killer?.cause).toBe('Crushed by a Brute');
    // The slow-motion replay is about whoever fell last.
    expect(w.player).toBe(two.player);
    for (let i = 0; i < 60; i++) w.stepDeath();
    expect(w.player).toBe(two.player);
  });

  it("keeps the Forge's second life for the last one standing", () => {
    const { w, one, two } = pair(61, { revive: true });
    disarm(w);
    knockOut(w, one);
    expect(one.down).toBe(true);
    expect(w.revived).toBe(false);
    knockOut(w, two);
    expect(w.revived).toBe(true);
    expect(two.down).toBe(false);
    expect(w.dead).toBe(false);
  });

  it('a downed fighter stops attacking and cannot dash', () => {
    const { w, one, two } = pair();
    one.weapons = [];
    two.weapons = [{ id: 'orbs', level: 3, timer: 0, alt: 0 }];
    w.step();
    expect(two.orbs.length).toBeGreaterThan(0);
    knockOut(w, two);
    w.step();
    expect(two.orbs).toHaveLength(0);
    expect(w.dash(1)).toBe(false);
  });

  it('lets both pick a card at every level-up, each for themselves', () => {
    const { w, one, two } = pair();
    disarm(w);
    w.gainXp(w.xpNeeded);
    w.step();
    expect(w.choosing).toBe(0);
    w.chooseAny({ type: 'weapon', id: 'laser', level: 1, isNew: true });
    expect(w.choices).not.toBeNull();
    expect(w.choosing).toBe(1);
    // Player 2 has no Orbital Laser yet, so it is still on offer to them as new.
    expect(w.allChoices()).toContainEqual({ type: 'weapon', id: 'laser', level: 1, isNew: true });
    w.chooseAny({ type: 'stat', id: 'power', level: 1 });
    expect(w.choices).toBeNull();
    expect(one.weapons.map((x) => x.id)).toEqual(['laser']);
    expect(two.weapons).toHaveLength(0);
    expect(two.stats.might).toBeGreaterThan(one.stats.might);
  });

  it('a chest pays both players', () => {
    const { w, two } = pair();
    disarm(w);
    w.dropChest(two.player.x, two.player.y, true);
    w.step();
    const t = w.treasure!;
    expect(t.rewards).toHaveLength(6);
    expect(t.owners).toEqual([0, 0, 0, 1, 1, 1]);
    const before = two.weapons.length + Object.values(two.statLevels).reduce((a, b) => a + b, 0);
    w.claimTreasure();
    const after =
      two.weapons.reduce((a, x) => a + x.level, 0) +
      Object.values(two.statLevels).reduce((a, b) => a + b, 0);
    expect(after).toBeGreaterThan(before);
    expect(w.treasure).toBeNull();
  });

  it("each player's shots hit with their own strength", () => {
    const dealt = (index: number) => {
      const { w } = pair(62);
      disarm(w);
      const f = w.fighters[index]!;
      f.stats.might = 10;
      f.stats.crit = 0;
      const e = put(w, 'brute', f.player.x, 200);
      e.hp = e.maxHp = 1e6;
      e.speed = 0;
      w.fighters[1]!.weapons = [{ id: 'rocket', level: 1, timer: 0, alt: 0 }];
      quiet(w, 0.9);
      return 1e6 - e.hp;
    };
    // The rocket is player 2's: only player 2's might counts.
    expect(dealt(1)).toBeCloseTo(dealt(0) * 10, 3);
  });

  it('brings a bigger, tougher horde', () => {
    const crowd = (coop: boolean) => {
      const w = new World({ seed: 63, stats: baseStats(), partner: coop ? {} : undefined });
      w.viewR = 600;
      w.fighters.forEach((f) => (f.weapons = []));
      for (let i = 0; i < 20 * 60; i++) {
        w.fighters.forEach((f) => (f.player.hp = f.stats.maxHp));
        w.step();
      }
      return { count: w.enemyCount, hp: w.enemies[0]!.maxHp / w.enemies[0]!.def.hp };
    };
    const solo = crowd(false);
    const both = crowd(true);
    expect(both.count).toBeGreaterThan(solo.count * 1.2);
    expect(both.hp).toBeGreaterThan(solo.hp);
  });

  it('survives a long fight with every skill on both players', () => {
    const w = new World({
      seed: 64,
      stats: baseStats(),
      partner: {},
      loadout: WEAPON_IDS.map((id) => ({ id, level: 5 })),
    });
    w.viewR = 600;
    w.gainXp(9000);
    for (let i = 0; i < 40 * 60; i++) {
      w.fighters.forEach((f, k) => {
        f.player.hp = f.stats.maxHp;
        f.player.moveX = Math.cos(i / 80 + k);
        f.player.moveY = Math.sin(i / 60 + k);
      });
      while (w.choices) w.choose(i % 3);
      if (w.treasure) w.claimTreasure();
      w.step();
      expect(w.projectileCount).toBeLessThanOrEqual(MAX_PROJECTILES);
      expect(w.enemyCount).toBeLessThanOrEqual(MAX_ENEMIES);
    }
    expect(w.kills).toBeGreaterThan(100);
    for (const f of w.fighters) expect(Number.isFinite(f.player.x + f.player.y)).toBe(true);
  });

  it("remembers the number of players, player 2's gear and the co-op bests", () => {
    const save = emptySave();
    expect(save.players).toBe(1);
    save.players = 2;
    save.starter2 = 'scythe';
    save.gold = 500;
    expect(wearCostume(save, 'ninja', 1)).toBe(true);
    expect([save.costume, save.costume2]).toEqual(['classic', 'ninja']);
    save.bestCoop.hell = { time: 90, kills: 12 };
    const loaded = loadSave({ getItem: () => JSON.stringify(save) });
    expect(loaded.players).toBe(2);
    expect([loaded.starter2, loaded.costume2]).toEqual(['scythe', 'ninja']);
    expect(loaded.bestCoop.hell).toEqual({ time: 90, kills: 12 });
    expect(loaded.best.hell).toEqual({ time: 0, kills: 0 });
    // Saves from before co-op load as they were, for one player.
    const old = loadSave({ getItem: () => JSON.stringify({ gold: 70, starter: 'axe' }) });
    expect([old.players, old.gold, old.starter]).toEqual([1, 70, 'axe']);
  });
});
