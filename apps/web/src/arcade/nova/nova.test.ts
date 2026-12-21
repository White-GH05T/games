import { describe, expect, it } from 'vitest';
import {
  NO_UPGRADES,
  loadout,
  powerDamage,
  sectorFor,
  SECTORS,
  upgradeCost,
  volley,
  WEAPONS,
  weaponUpgradeCost,
  type UpgradeId,
} from './content';
import {
  buyShip,
  buyUpgrade,
  buyWeapon,
  emptySave,
  loadSave,
  saveLoadout,
  upgradeWeapon,
  writeSave,
} from './meta';
import { MAX_ENEMIES, MAX_ENEMY_SHOTS, MAX_PICKUPS, MAX_SHOTS, Nova, STEP } from './sim';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

/** Flies a simple autopilot: weave under the nearest enemy and use the ability on cooldown. */
function fly(sim: Nova, seconds: number) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps && !sim.done; i++) {
    const p = sim.player;
    let tx = Math.sin(sim.t * 0.7) * sim.halfW * 0.6;
    for (let k = 0; k < sim.enemies.n; k++) {
      const e = sim.enemies.items[k]!;
      if (e.alive) {
        tx = e.x;
        break;
      }
    }
    p.moveX = Math.max(-1, Math.min(1, (tx - p.x) / 3));
    p.moveZ = 0;
    if (i % 120 === 0) sim.useAbility();
    sim.step(STEP);
  }
}

describe('nova content', () => {
  it('adds barrels with power and keeps adding damage forever', () => {
    for (const w of WEAPONS) {
      expect(volley(w.id, 1).length).toBeGreaterThan(0);
      expect(volley(w.id, 40).length).toBeGreaterThanOrEqual(volley(w.id, 1).length);
    }
    expect(volley('blaster', 6).length).toBeGreaterThan(volley('blaster', 1).length);
    expect(powerDamage(100)).toBeGreaterThan(powerDamage(50));
  });

  it('makes every upgrade dearer than the last, with no top level', () => {
    for (const id of Object.keys(NO_UPGRADES) as UpgradeId[]) {
      expect(upgradeCost(id, 30)).toBeGreaterThan(upgradeCost(id, 29));
      expect(Number.isFinite(upgradeCost(id, 30))).toBe(true);
    }
    expect(weaponUpgradeCost('laser', 10)).toBeGreaterThan(weaponUpgradeCost('laser', 9));
  });

  it('keeps upgraded loadouts sane', () => {
    const up = { ...NO_UPGRADES };
    for (const id of Object.keys(up) as UpgradeId[]) up[id] = 200;
    const lo = loadout('specter', 'laser', 200, up);
    expect(lo.interval).toBeGreaterThan(0.03);
    expect(lo.cooldown).toBeGreaterThan(1);
    expect(lo.speed).toBeLessThan(60);
    expect(lo.maxHp).toBeGreaterThan(1000);
  });

  it('cycles sectors', () => {
    expect(sectorFor(1)).toBe(SECTORS[0]);
    expect(sectorFor(SECTORS.length + 1)).toBe(SECTORS[0]);
  });
});

describe('nova save', () => {
  it('buys ships, weapons and upgrades only with enough coins', () => {
    const save = emptySave();
    expect(buyShip(save, 'viper')).toBe(false);
    save.coins = 100000;
    expect(buyShip(save, 'viper')).toBe(true);
    expect(save.ship).toBe('viper');
    expect(buyWeapon(save, 'spread')).toBe(true);
    expect(upgradeWeapon(save, 'spread')).toBe(true);
    expect(save.weapons.spread).toBe(2);
    expect(buyUpgrade(save, 'armor')).toBe(true);
    expect(saveLoadout(save).weapon.id).toBe('spread');
    // Selecting an owned ship is free.
    const coins = save.coins;
    expect(buyShip(save, 'falcon')).toBe(true);
    expect(save.coins).toBe(coins);
  });

  it('round-trips and survives junk', () => {
    const storage = memoryStorage();
    const save = emptySave();
    save.coins = 1234;
    save.unlocked = 7;
    save.weapons.missile = 3;
    save.weapon = 'missile';
    writeSave(save, storage);
    const back = loadSave(storage);
    expect(back.coins).toBe(1234);
    expect(back.unlocked).toBe(7);
    expect(back.weapon).toBe('missile');
    storage.setItem('nova.save', '{"coins":"x","ships":["nope"],"weapon":"laser","unlocked":-4}');
    const junk = loadSave(storage);
    expect(junk.coins).toBe(0);
    expect(junk.ships).toEqual(['falcon']);
    expect(junk.weapon).toBe('blaster');
    expect(junk.unlocked).toBe(1);
  });
});

describe('nova sim', () => {
  it('is deterministic for a seed', () => {
    const lo = loadout('falcon', 'blaster', 1, NO_UPGRADES);
    const a = new Nova({ seed: 7, level: 3, loadout: lo });
    const b = new Nova({ seed: 7, level: 3, loadout: lo });
    fly(a, 20);
    fly(b, 20);
    expect(a.kills).toBe(b.kills);
    expect(a.coins).toBe(b.coins);
    expect(a.player.hp).toBe(b.player.hp);
  });

  it('clears a level with a strong ship: waves, then the boss, then coins', () => {
    const up = { ...NO_UPGRADES, damage: 40, armor: 60, shield: 40, firerate: 10 };
    const sim = new Nova({ seed: 3, level: 2, loadout: loadout('titan', 'spread', 12, up) });
    let sawBoss = false;
    for (let s = 0; s < 400 && !sim.done; s++) {
      fly(sim, 1);
      if (sim.boss) sawBoss = true;
    }
    expect(sawBoss).toBe(true);
    expect(sim.state).toBe('cleared');
    expect(sim.wave).toBe(sim.waves);
    expect(sim.coins).toBeGreaterThan(0);
    expect(sim.bonus).toBeGreaterThan(0);
    expect(sim.progress).toBe(1);
  });

  it('a fresh ship can die on a late level', () => {
    const sim = new Nova({
      seed: 11,
      level: 25,
      loadout: loadout('falcon', 'blaster', 1, NO_UPGRADES),
    });
    // Sit still in the middle and take everything.
    for (let i = 0; i < 300 * 60 && !sim.done; i++) sim.step(STEP);
    expect(sim.state).toBe('dead');
  });

  it('stays inside its caps under heavy load on a deep level', () => {
    const up = { ...NO_UPGRADES, armor: 400, shield: 200, firerate: 40 };
    const sim = new Nova({ seed: 5, level: 60, loadout: loadout('specter', 'missile', 40, up) });
    sim.player.power = 30;
    let peakEnemies = 0;
    let peakShots = 0;
    for (let s = 0; s < 120 && !sim.done; s++) {
      fly(sim, 0.5);
      peakEnemies = Math.max(peakEnemies, sim.enemies.n);
      peakShots = Math.max(peakShots, sim.shots.n);
      sim.blasts.length = 0;
      expect(sim.enemies.n).toBeLessThanOrEqual(MAX_ENEMIES);
      expect(sim.shots.n).toBeLessThanOrEqual(MAX_SHOTS);
      expect(sim.enemyShots.n).toBeLessThanOrEqual(MAX_ENEMY_SHOTS);
      expect(sim.pickups.n).toBeLessThanOrEqual(MAX_PICKUPS);
      expect(Number.isFinite(sim.player.x)).toBe(true);
    }
    expect(peakEnemies).toBeGreaterThan(0);
    expect(peakShots).toBeGreaterThan(50);
  });

  it('power pickups raise firepower without limit', () => {
    const sim = new Nova({
      seed: 1,
      level: 1,
      loadout: loadout('falcon', 'laser', 5, NO_UPGRADES),
    });
    sim.player.power = 500;
    expect(sim.firepower).toBe(504);
    fly(sim, 2);
    expect(sim.shots.n).toBeGreaterThan(0);
  });

  it('nova blast hits everything and clears enemy fire', () => {
    const sim = new Nova({
      seed: 9,
      level: 4,
      loadout: loadout('phoenix', 'blaster', 1, NO_UPGRADES),
    });
    fly(sim, 8);
    sim.player.abilityCd = 0;
    sim.player.abilityT = 0;
    const before = sim.kills;
    expect(sim.useAbility()).toBe(true);
    expect(sim.enemyShots.n).toBe(0);
    expect(sim.kills).toBeGreaterThanOrEqual(before);
    expect(sim.useAbility()).toBe(false);
  });
});
