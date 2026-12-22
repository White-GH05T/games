import { describe, expect, it } from 'vitest';
import {
  DIFFICULTY_INFO,
  FORGE,
  RARITIES,
  STARTERS,
  STAT_BOOSTS,
  WEAPONS,
  baseStats,
  bossChunk,
  forgeCost,
  xpForLevel,
  type Difficulty,
  type WeaponId,
  type Rarity,
  type StatId,
} from './content';
import { buyForge, emptySave, loadSave, startingStats, writeSave } from './meta';
import { MAX_ENEMIES, MAX_PROJECTILES, World, type Enemy, type Treasure } from './world';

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
    for (const id of Object.keys(WEAPONS) as (keyof typeof WEAPONS)[]) {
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
    expect(w.beams.length).toBe(3);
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
