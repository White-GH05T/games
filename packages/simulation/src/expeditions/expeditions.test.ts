import { gameData, type GameData, type MishapId } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { migrateSave, type SaveGame } from '../save.js';
import { Simulation } from '../simulation.js';
import { plannedSupplyDays } from './expeditions.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };

/**
 * Game data without wolves or illness at home. `danger` sets every destination's daily
 * chance of a mishap; `only` limits mishaps to one kind.
 */
function rules(danger = 0, only?: MishapId): GameData {
  const data = JSON.parse(JSON.stringify(gameData)) as Mutable<GameData>;
  data.wildlife.wolves.chancePerHour = 0;
  for (const disease of Object.values(data.diseases)) disease.chancePerDay = 0;
  for (const dest of Object.values(data.expeditions.destinations)) dest.danger = danger;
  data.expeditions.seasonDanger = { spring: 1, summer: 1, autumn: 1, winter: 1 };
  data.expeditions.skillSafety = 0;
  data.expeditions.partySafety = 0;
  if (only) {
    for (const m of Object.values(data.expeditions.mishaps)) m.weight = m.id === only ? 1 : 0;
  }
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

const newSim = (data = rules()) =>
  new Simulation({ seed: 'expedition', difficulty: 'easy', worldSize: 'small', data });

const party = (sim: Simulation, n: number) =>
  sim
    .snapshot()
    .survivors.slice(0, n)
    .map((s) => s.id);

const rejections = (events: SimEvent[]) =>
  events.flatMap((e) => (e.type === 'commandRejected' ? [e.reason] : []));

const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

describe('expeditions', () => {
  it('sends a party off with rations and brings them home with finds', () => {
    const sim = newSim();
    const before = sim.snapshot();
    const members = party(sim, 2);
    const days = plannedSupplyDays('riverMeadows', sim.data);
    expect(days).toBe(4);
    send(sim, { type: 'launchExpedition', destination: 'riverMeadows', members, supplyDays: days });
    const departure = run(sim, 1);
    expect(of(departure, 'expeditionDeparted')).toHaveLength(1);

    const away = sim.snapshot();
    expect(away.survivors.map((s) => s.id)).not.toContain(members[0]);
    expect(away.economy.survivors).toBe(before.economy.survivors - 2);
    expect(away.expeditions).toHaveLength(1);
    const e = away.expeditions[0]!;
    expect(e.phase).toBe('outbound');
    expect(e.rationDays).toBe(4);
    expect(e.expectedBack).toBe(e.departed + 4 * DAY);
    // Two people, four days: 2 × 4 × 2 water, and the food came out of the stores.
    expect(before.economy.stock.water - away.economy.stock.water).toBe(16_000);
    expect(away.economy.today.flows.water?.expeditions).toBe(-16_000);

    const trip = run(sim, 5 * DAY, (ev) => of(ev, 'expeditionReturned').length > 0);
    expect(of(trip, 'expeditionArrived')).toHaveLength(1);
    const [home] = of(trip, 'expeditionReturned');
    expect(home).toMatchObject({ outcome: 'success', reason: null, lost: [] });
    expect(home!.names).toHaveLength(2);
    expect(Object.values(home!.haul).reduce((a, b) => a + (b ?? 0), 0)).toBeGreaterThan(0);

    const after = sim.snapshot();
    expect(after.expeditions).toHaveLength(0);
    expect(after.economy.survivors).toBe(before.economy.survivors);
    const back = after.survivors.find((s) => s.id === members[0])!;
    const was = before.survivors.find((s) => s.id === members[0])!;
    expect(back.experience.foraging).toBeGreaterThan(was.experience.foraging);
    expect(after.survivors.map((s) => s.id)).toEqual(
      [...after.survivors.map((s) => s.id)].sort((a, b) => a - b),
    );
  });

  it('refuses parties and rations that cannot work', () => {
    const sim2 = newSim();
    const all = sim2.snapshot().survivors.map((s) => s.id);
    send(sim2, {
      type: 'launchExpedition',
      destination: 'atlantis',
      members: [all[0]!],
      supplyDays: 4,
    });
    send(sim2, {
      type: 'launchExpedition',
      destination: 'emptyTown',
      members: [all[0]!],
      supplyDays: 2,
    });
    send(sim2, {
      type: 'launchExpedition',
      destination: 'oldQuarry',
      members: [all[0]!, all[0]!],
      supplyDays: 5,
    });
    send(sim2, {
      type: 'launchExpedition',
      destination: 'oldQuarry',
      members: all.slice(0, 6),
      supplyDays: 5,
    });
    send(sim2, {
      type: 'launchExpedition',
      destination: 'oldQuarry',
      members: [all[0]!],
      supplyDays: 21,
    });
    send(sim2, {
      type: 'launchExpedition',
      destination: 'riverMeadows',
      members: [all[0]!],
      supplyDays: 4,
    });
    send(sim2, {
      type: 'launchExpedition',
      destination: 'riverMeadows',
      members: [all[1]!],
      supplyDays: 4,
    });
    send(sim2, {
      type: 'launchExpedition',
      destination: 'riverMeadows',
      members: [all[2]!],
      supplyDays: 4,
    });
    send(sim2, {
      type: 'launchExpedition',
      destination: 'riverMeadows',
      members: [all[0]!],
      supplyDays: 4,
    });
    const events = run(sim2, 1);
    expect(rejections(events)).toEqual([
      'Unknown destination "atlantis".',
      'Pack between 4 and 20 days of rations for the empty town.',
      'Someone was chosen twice.',
      'At most 5 can go on one expedition.',
      'Pack between 3 and 20 days of rations for the old quarry.',
      'No more than 2 expeditions can be away at once.',
      'No more than 2 expeditions can be away at once.',
    ]);
    expect(of(events, 'expeditionDeparted')).toHaveLength(2);
  });

  it('keeps someone at home', () => {
    const data = rules() as Mutable<GameData>;
    data.expeditions.maxParty = 12;
    const sim = newSim(data as GameData);
    const all = sim.snapshot().survivors.map((s) => s.id);
    send(sim, {
      type: 'launchExpedition',
      destination: 'riverMeadows',
      members: all,
      supplyDays: 4,
    });
    expect(rejections(run(sim, 1))).toEqual([
      'Someone has to stay behind to keep the settlement going.',
    ]);
  });

  it('refuses rations the stores cannot spare', () => {
    const sim = newSim();
    const save = sim.save() as Mutable<SaveGame>;
    for (const id of ['food', 'grain', 'meat', 'vegetables'] as const)
      save.state.economy.stock[id] = 0;
    const poor = Simulation.load(save, { data: sim.data });
    send(poor, {
      type: 'launchExpedition',
      destination: 'riverMeadows',
      members: party(poor, 1),
      supplyDays: 4,
    });
    expect(rejections(run(poor, 1))).toEqual(['There is not enough food for 4 days of rations.']);
  });

  it('can be called back, and comes home as far as it had gone', () => {
    const sim = newSim();
    send(sim, {
      type: 'launchExpedition',
      destination: 'emptyTown',
      members: party(sim, 2),
      supplyDays: 7,
    });
    run(sim, 1);
    const id = sim.snapshot().expeditions[0]!.id;
    run(sim, DAY / 2);
    send(sim, { type: 'recallExpedition', expedition: id });
    const events = run(sim, DAY, (ev) => of(ev, 'expeditionReturned').length > 0);
    expect(of(events, 'expeditionTurnedBack')[0]).toMatchObject({ reason: 'recalled' });
    const [home] = of(events, 'expeditionReturned');
    expect(home).toMatchObject({ outcome: 'cutShort', reason: 'recalled', haul: {} });
    // Half a day out, half a day back.
    expect(home!.tick).toBeLessThanOrEqual(DAY + 2);
    send(sim, { type: 'recallExpedition', expedition: id });
    expect(rejections(run(sim, 1))).toEqual(['That expedition is no longer away.']);
    // Uneaten rations went back into the stores.
    expect(sim.snapshot().economy.today.flows.water?.expeditions).toBeGreaterThan(-28_000);
  });

  it('turns back when the rations will not stretch to a search', () => {
    const sim = newSim();
    send(sim, {
      type: 'launchExpedition',
      destination: 'riverMeadows',
      members: party(sim, 1),
      supplyDays: 2,
    });
    const events = run(sim, 4 * DAY, (ev) => of(ev, 'expeditionReturned').length > 0);
    expect(of(events, 'expeditionTurnedBack')[0]).toMatchObject({ reason: 'supplies' });
    expect(of(events, 'expeditionReturned')[0]).toMatchObject({ outcome: 'cutShort', haul: {} });
  });

  it('turns back when someone is hurt', () => {
    const sim = newSim(rules(1, 'injury'));
    send(sim, {
      type: 'launchExpedition',
      destination: 'farWoods',
      members: party(sim, 2),
      supplyDays: 7,
    });
    const events = run(sim, 6 * DAY, (ev) => of(ev, 'expeditionReturned').length > 0);
    expect(of(events, 'expeditionMishap')[0]).toMatchObject({ mishap: 'injury' });
    expect(of(events, 'expeditionTurnedBack')[0]).toMatchObject({ reason: 'hurt' });
    expect(of(events, 'expeditionReturned')).toHaveLength(1);
  });

  it('can be lost with everyone in it', () => {
    const data = rules(1, 'attack') as Mutable<GameData>;
    data.expeditions.attackHarm = { min: 100, max: 100 };
    const sim = newSim(data as GameData);
    const members = party(sim, 2);
    const population = sim.snapshot().economy.survivors;
    send(sim, { type: 'launchExpedition', destination: 'oldQuarry', members, supplyDays: 5 });
    const events = run(sim, 2 * DAY, (ev) => of(ev, 'expeditionLost').length > 0);
    expect(
      of(events, 'survivorDied')
        .map((e) => e.survivor)
        .sort(),
    ).toEqual([...members].sort());
    expect(of(events, 'expeditionLost')).toHaveLength(1);
    const after = sim.snapshot();
    expect(after.expeditions).toHaveLength(0);
    expect(after.economy.survivors).toBe(population - 2);
  });

  it('saves and restores a party on the road exactly', () => {
    const sim = newSim(rules(0.3));
    send(sim, {
      type: 'launchExpedition',
      destination: 'emptyTown',
      members: party(sim, 3),
      supplyDays: 7,
    });
    run(sim, DAY + 7);
    const copy = Simulation.load(JSON.parse(JSON.stringify(sim.save())), { data: sim.data });
    expect(copy.hash()).toBe(sim.hash());
    run(sim, 4 * DAY);
    run(copy, 4 * DAY);
    expect(copy.hash()).toBe(sim.hash());
  });

  it('upgrades saves from before expeditions', () => {
    const sim = newSim();
    const save = sim.save() as unknown as Mutable<Record<string, unknown>>;
    const state = save.state as Record<string, unknown>;
    delete state.expeditions;
    save.saveVersion = 6;
    const upgraded = migrateSave(save, sim.data);
    expect(upgraded.state.expeditions).toEqual({ list: [], nextId: 1, revision: 0 });
    expect(Simulation.load(save, { data: sim.data }).hash()).toBe(sim.hash());
  });
});
