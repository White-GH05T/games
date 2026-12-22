import { describe, expect, it } from 'vitest';
import {
  FORGE,
  RARITIES,
  STAT_BOOSTS,
  WEAPONS,
  baseStats,
  forgeCost,
  xpForLevel,
  type Rarity,
} from './content';
import { buyForge, emptySave, loadSave, startingStats, writeSave } from './meta';
import { MAX_ENEMIES, MAX_PROJECTILES, World, type Treasure } from './world';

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
    store.set('sticky.save', '{not json');
    expect(loadSave(storage)).toEqual(emptySave());
  });
});
