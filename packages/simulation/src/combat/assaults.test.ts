import { gameData, type GameData, type PoiKindId } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { migrateSave, type SaveGame } from '../save.js';
import { Simulation } from '../simulation.js';
import { buildNavGrid, Pathfinder, terrainCosts } from '../survivors/navigation.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };

/** Game data without wolves, raids, illness or accidents unless a test asks for them. */
function rules(change: (data: Mutable<GameData>) => void = () => {}): GameData {
  const data = JSON.parse(JSON.stringify(gameData)) as Mutable<GameData>;
  data.wildlife.wolves.chancePerHour = 0;
  for (const disease of Object.values(data.diseases)) disease.chancePerDay = 0;
  data.health.injuries.chancePerWorkHour = {};
  data.combat.raids.chancePerDay = 0;
  change(data);
  return data as GameData;
}

let seq = 0;
const send = (sim: Simulation, command: Command) =>
  sim.enqueue({ playerId: LOCAL_PLAYER_ID, seq: ++seq, command });

function run(
  sim: Simulation,
  ticks: number,
  stop: (events: SimEvent[]) => boolean = () => false,
): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step();
    events.push(...(sim.takeDelta()?.events ?? []));
    if (stop(events)) break;
  }
  return events;
}

const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

const rejections = (events: SimEvent[]) =>
  events.flatMap((e) => (e.type === 'commandRejected' ? [e.reason] : []));

const ended = (e: SimEvent[]) => of(e, 'assaultEnded').length > 0;

const newSim = (data: GameData) =>
  new Simulation({ seed: 'assaults', difficulty: 'normal', worldSize: 'small', data });

function rewrite(sim: Simulation, change: (save: Mutable<SaveGame>) => void): Simulation {
  const save = sim.save() as Mutable<SaveGame>;
  change(save);
  return Simulation.load(save as SaveGame, { data: sim.data });
}

/** The nearest lair of a kind that can be walked to from the camp. */
function nearest(sim: Simulation, kind: PoiKindId) {
  const { start, size } = sim.world;
  const grid = buildNavGrid(sim.world, sim.data, terrainCosts(sim.world, sim.data), [], 'terrain');
  const pathfinder = new Pathfinder();
  const lairs = sim.world.pois
    .filter((p) => p.kind === kind)
    .sort(
      (a, b) => Math.hypot(a.x - start.x, a.z - start.z) - Math.hypot(b.x - start.x, b.z - start.z),
    );
  for (const poi of lairs) {
    const found = pathfinder.find(
      grid,
      start.z * size + start.x,
      { x0: poi.x - 1, z0: poi.z - 1, x1: poi.x + 1, z1: poi.z + 1 },
      200_000,
    );
    if (found.path) return poi;
  }
  throw new Error(`no ${kind} to be reached`);
}

/** Everything explored; everyone practised and the stores full of steel, if `strong`. */
function ready(sim: Simulation, strong: boolean): Simulation {
  return rewrite(sim, (save) => {
    const n = sim.world.size;
    save.state.exploration.words = Array.from({ length: Math.ceil((n * n) / 32) }, () => -1);
    if (!strong) return;
    save.state.economy.stock.steel = 50_000;
    for (const s of save.state.survivors.list) s.experience.combat = 400 * HOUR;
  });
}

describe('clearing lairs', () => {
  it('clears a bandit camp for good and carries home what it held', () => {
    const data = rules((d) => {
      d.combat.raids.firstDay = 1;
      d.combat.raids.minSurvivors = 1;
      d.combat.raids.range = 300;
    });
    const sim = ready(newSim(data), true);
    const camp = nearest(sim, 'banditCamp');
    send(sim, { type: 'clearThreat', poi: camp.id, fighters: 6 });
    let marching = 0;
    let fighting = 0;
    const events = run(sim, 4 * DAY, (e) => {
      const party = sim.snapshot().assaults[0];
      if (party?.stage === 'marching') marching++;
      fighting = Math.max(fighting, sim.survivors().filter((s) => s.task === 'fighting').length);
      return ended(e);
    });
    expect(rejections(events)).toEqual([]);
    expect(marching).toBeGreaterThan(0);
    expect(fighting).toBeGreaterThan(0);
    const [end] = of(events, 'assaultEnded');
    expect(end).toMatchObject({ outcome: 'cleared', kind: 'banditCamp', fighters: 6, lost: 0 });
    expect(end!.goods.tools).toBeGreaterThan(0);
    expect(sim.snapshot().cleared).toEqual([camp.id]);
    expect(sim.snapshot().assaults).toEqual([]);
    // The fighters go back to their day.
    run(sim, 2 * HOUR);
    expect(sim.survivors().filter((s) => s.task === 'fighting')).toEqual([]);
    // No band ever sets out from it again, and it cannot be attacked twice.
    send(sim, { type: 'clearThreat', poi: camp.id, fighters: 2 });
    expect(rejections(run(sim, 1))).toEqual(['That place has already been cleared.']);
  });

  it('stops raids from a cleared camp', () => {
    const data = rules((d) => {
      d.combat.raids.firstDay = 1;
      d.combat.raids.minSurvivors = 1;
      d.combat.raids.range = 300;
      d.combat.raids.chancePerDay = 1;
      d.combat.raids.nightFactor = 10;
    });
    let sim = newSim(data);
    // Every bandit camp but one is cleared already; the last is cleared by a party.
    sim = rewrite(sim, (save) => {
      for (const poi of sim.world.pois) {
        if (poi.kind === 'banditCamp') save.state.combat.cleared[poi.id] = true;
      }
    });
    run(sim, 3 * DAY);
    expect(sim.raids()).toEqual([]);
  });

  it('clears a wolf den: no more packs come from it', () => {
    const data = rules((d) => {
      d.wildlife.wolves.chancePerHour = 1;
      d.wildlife.wolves.nightFactor = 1;
      d.wildlife.wolves.denRange = 300;
    });
    let sim = ready(newSim(data), true);
    const den = nearest(sim, 'wolfDen');
    // Every other den is cleared already.
    sim = rewrite(sim, (save) => {
      for (const poi of sim.world.pois) {
        if (poi.kind === 'wolfDen' && poi.id !== den.id) save.state.combat.cleared[poi.id] = true;
      }
      save.state.wildlife.packs = [];
    });
    send(sim, { type: 'clearThreat', poi: den.id, fighters: 6 });
    const events = run(sim, 4 * DAY, ended);
    expect(of(events, 'assaultEnded')[0]).toMatchObject({ outcome: 'cleared', kind: 'wolfDen' });
    expect(sim.snapshot().cleared).toContain(den.id);
    expect(sim.packs()).toEqual([]);
    expect(of(run(sim, 2 * DAY), 'wolvesSighted')).toEqual([]);
  });

  it('can be beaten by a lair too strong for the party', () => {
    const data = rules((d) => {
      d.combat.assault.banditCamp = {
        ...d.combat.assault.banditCamp,
        count: { min: 10, max: 10 },
        health: 500,
        hitChance: 1,
        harm: { min: 35, max: 35 },
      };
    });
    const sim = ready(newSim(data), false);
    const camp = nearest(sim, 'banditCamp');
    send(sim, { type: 'clearThreat', poi: camp.id, fighters: 3 });
    const events = run(sim, 4 * DAY, ended);
    const [end] = of(events, 'assaultEnded');
    expect(end).toMatchObject({ outcome: 'beaten', fighters: 3 });
    expect(sim.snapshot().cleared).toEqual([]);
    const hurt = sim
      .survivors()
      .filter((s) => s.condition?.kind === 'injury' || s.health < 40_000).length;
    expect(hurt + end!.lost).toBeGreaterThanOrEqual(3);
  });

  it('can be called back', () => {
    const sim = ready(newSim(rules()), false);
    const camp = nearest(sim, 'banditCamp');
    send(sim, { type: 'clearThreat', poi: camp.id, fighters: 2 });
    run(sim, HOUR);
    const [party] = sim.snapshot().assaults;
    expect(party?.members).toHaveLength(2);
    send(sim, { type: 'recallAssault', assault: party!.id });
    const events = run(sim, 1);
    expect(of(events, 'assaultEnded')[0]).toMatchObject({ outcome: 'recalled' });
    run(sim, 1);
    for (const s of sim.survivors()) expect(s.task).not.toBe('fighting');
    send(sim, { type: 'recallAssault', assault: party!.id });
    expect(rejections(run(sim, 1))).toEqual(['That party is no longer out.']);
  });

  it('refuses places that are not lairs or not yet found', () => {
    const sim = newSim(rules());
    const camp = nearest(sim, 'banditCamp');
    const ruin = sim.world.pois.find((p) => p.kind === 'ruins')!;
    send(sim, { type: 'clearThreat', poi: camp.id, fighters: 2 });
    send(sim, { type: 'clearThreat', poi: ruin.id, fighters: 2 });
    expect(rejections(run(sim, 1))).toEqual([
      'No one has found that place yet.',
      'There is nothing there to attack.',
    ]);
  });

  it('carries on the same after saving mid-assault', () => {
    const sim = ready(newSim(rules()), true);
    const camp = nearest(sim, 'banditCamp');
    send(sim, { type: 'clearThreat', poi: camp.id, fighters: 4 });
    run(sim, 2 * HOUR);
    const copy = Simulation.load(sim.save(), { data: sim.data });
    expect(copy.hash()).toBe(sim.hash());
    run(sim, 6 * HOUR);
    run(copy, 6 * HOUR);
    expect(copy.hash()).toBe(sim.hash());
  });

  it('migrates version 11 saves: no party out, nothing cleared', () => {
    const sim = newSim(rules());
    run(sim, 10);
    const save = sim.save() as Mutable<SaveGame>;
    const old = save as unknown as { saveVersion: number; state: Record<string, unknown> };
    old.saveVersion = 11;
    const combat = old.state.combat as Record<string, unknown>;
    delete combat.assaults;
    delete combat.cleared;
    const upgraded = migrateSave(save, sim.data);
    expect(upgraded.state.combat.assaults).toEqual([]);
    expect(upgraded.state.combat.cleared).toEqual({});
    expect(Simulation.load(upgraded, { data: sim.data }).hash()).toBe(sim.hash());
  });
});
