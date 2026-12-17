import { DISEASE_IDS, gameData, type DiseaseId, type GameData } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import { calendarAt, ticksPerDay } from '../calendar.js';
import type { SimEvent } from '../events.js';
import { migrateSave, type SaveGame } from '../save.js';
import { illnessChance } from './health.js';
import { Simulation } from '../simulation.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;

const clone = (): GameData => JSON.parse(JSON.stringify(gameData)) as GameData;

/** Game data where nobody falls ill or gets hurt unless a test says so. */
function healthy(): GameData {
  const data = clone() as { -readonly [K in keyof GameData]: GameData[K] };
  const diseases = data.diseases as Record<DiseaseId, { chancePerDay: number; contagion: number }>;
  for (const id of DISEASE_IDS) {
    diseases[id].chancePerDay = 0;
    diseases[id].contagion = 0;
  }
  (data.health.injuries as { chancePerWorkHour: object }).chancePerWorkHour = {};
  return data;
}

let seq = 0;
const send = (sim: Simulation, command: Command) =>
  sim.enqueue({ playerId: LOCAL_PLAYER_ID, seq: ++seq, command });

function run(sim: Simulation, ticks: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step();
    events.push(...(sim.takeDelta()?.events ?? []));
  }
  return events;
}

/** Ticks until just after the next midnight. */
const toMidnight = (sim: Simulation) => {
  const day = ticksPerDay(gameData);
  const { secondOfDay } = calendarAt(sim.tick, gameData);
  return day - Math.round((secondOfDay / 86_400) * day) + 1;
};

/** Rewrites a game through a save: the easiest way to set up a precise situation. */
function rewrite(sim: Simulation, change: (save: SaveGame) => void, data = sim.data): Simulation {
  const save = JSON.parse(JSON.stringify(sim.save())) as SaveGame;
  change(save);
  return Simulation.load(save, { data });
}

const newSim = (data: GameData, seed = 'health') =>
  new Simulation({ seed, difficulty: 'normal', worldSize: 'small', data });

/** Gives the first survivor an illness with `hours` left. */
function makeIll(sim: Simulation, kind: DiseaseId | 'injury', hours: number): Simulation {
  return rewrite(sim, (save) => {
    const s = save.state.survivors.list[0]!;
    s.condition = { kind, left: hours * 1000 };
  });
}

/** Places a building near the start and finishes it at once. */
function finished(sim: Simulation, type: 'healer', workers: number): Simulation {
  const { x: sx, z: sz } = sim.world.start;
  for (let r = 4; r < 40; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (!sim.checkPlacement(type, sx + dx, sz + dz, 0).ok) continue;
        send(sim, { type: 'placeBuilding', building: type, x: sx + dx, z: sz + dz, rotation: 0 });
        run(sim, 1);
        const id = sim.buildings().at(-1)!.id;
        return rewrite(sim, (save) => {
          const b = save.state.buildings.list.find((x) => x.id === id)!;
          Object.assign(b, {
            level: 1,
            construction: null,
            workerTarget: workers,
            status: 'noWorkers',
            health: gameData.buildings[type].maxHealth,
          });
          save.state.survivors.jobsDirty = true;
        });
      }
    }
  }
  throw new Error(`no site for ${type}`);
}

const recoveredAfter = (events: SimEvent[], id: number) =>
  events.findIndex((e) => e.type === 'recovered' && e.survivor === id);

describe('illness', () => {
  it('strikes healthy survivors, keeps the bedridden off work, and passes', () => {
    const data = healthy();
    (data.diseases.fever as { chancePerDay: number }).chancePerDay = 1;
    const sim = newSim(data);
    const events = run(sim, 2 * ticksPerDay(data));
    const ill = events.filter((e) => e.type === 'fellIll');
    expect(ill.length).toBeGreaterThan(0);
    expect(ill.every((e) => e.type === 'fellIll' && e.disease === 'fever')).toBe(true);
    const sick = sim.survivors().filter((s) => s.condition?.kind === 'fever');
    expect(sick.length).toBeGreaterThan(0);
    // Too ill to work: nobody sick is working or building.
    for (const s of sick) expect(['working', 'building']).not.toContain(s.task);
    // Fevers end within their longest course.
    const later = run(sim, (data.diseases.fever.days.max + 1) * ticksPerDay(data));
    expect(later.some((e) => e.type === 'recovered')).toBe(true);
  });

  it('is more likely in winter, in the cold, hungry and sleeping rough', () => {
    const none = {
      cold: false,
      hungry: false,
      thirsty: false,
      exhausted: false,
      homeless: false,
      poorDiet: false,
    };
    const chill = gameData.diseases.chill;
    const spring = illnessChance(chill, 'spring', none);
    expect(spring).toBe(chill.chancePerDay);
    expect(illnessChance(chill, 'winter', none)).toBeGreaterThan(spring);
    const miserable = { ...none, cold: true, hungry: true, homeless: true };
    expect(illnessChance(chill, 'spring', miserable)).toBeCloseTo(
      spring * chill.risks.cold * chill.risks.hungry * chill.risks.homeless,
    );
  });

  it('spreads to those sharing a home', () => {
    const data = healthy();
    (data.diseases.flux as { contagion: number }).contagion = 1;
    const sim = makeIll(newSim(data), 'flux', 200);
    const events = run(sim, ticksPerDay(data));
    const caught = events.filter((e) => e.type === 'fellIll');
    expect(caught.length).toBeGreaterThan(0);
    expect(caught.every((e) => e.type === 'fellIll' && e.caught && e.disease === 'flux')).toBe(
      true,
    );
  });

  it('can kill, and the death names the illness', () => {
    const data = healthy();
    (data.diseases.fever as { harmPerHour: number }).harmPerHour = 10;
    let sim = makeIll(newSim(data), 'fever', 500);
    const id = sim.survivors()[0]!.id;
    sim = rewrite(sim, (save) => {
      save.state.survivors.list[0]!.health = 30_000;
    });
    const events = run(sim, 6 * HOUR);
    const death = events.find((e) => e.type === 'survivorDied' && e.survivor === id);
    expect(death).toMatchObject({ cause: 'fever' });
  });
});

describe('injuries', () => {
  it('happen at risky work and keep the injured in bed', () => {
    const data = healthy();
    (data.health.injuries as { chancePerWorkHour: object }).chancePerWorkHour = {
      construction: 0.1,
    };
    // Each builder risks an injury every working hour; across a few settlements some
    // are hurt.
    let injuries = 0;
    for (const seed of ['health', 'health-2', 'health-3']) {
      const sim = newSim(data, seed);
      const { x: sx, z: sz } = sim.world.start;
      outer: for (let r = 4; r < 40; r++) {
        for (let dx = -r; dx <= r; dx++) {
          if (sim.checkPlacement('shelter', sx + dx, sz + r, 0).ok) {
            send(sim, {
              type: 'placeBuilding',
              building: 'shelter',
              x: sx + dx,
              z: sz + r,
              rotation: 0,
            });
            break outer;
          }
        }
      }
      const events = run(sim, ticksPerDay(data));
      injuries += events.filter((e) => e.type === 'injured').length;
      const hurt = sim.survivors().filter((s) => s.condition?.kind === 'injury');
      for (const s of hurt) expect(s.task).not.toBe('building');
    }
    expect(injuries).toBeGreaterThan(0);
  });
});

describe("the healer's hut", () => {
  it('takes in patients who recover faster and use medicine', () => {
    const data = healthy();
    const setup = (healer: boolean) => {
      let sim = newSim(data, 'healer');
      if (healer) sim = finished(sim, 'healer', 1);
      sim = makeIll(sim, 'fever', 72);
      return rewrite(sim, (save) => {
        save.state.economy.stock.medicine = 20_000;
      });
    };
    const resting = setup(false);
    const treated = setup(true);
    const id = treated.survivors()[0]!.id;
    const restEvents = run(resting, 3 * ticksPerDay(data));
    const treatEvents = run(treated, 3 * ticksPerDay(data));
    const restHours = recoveredAfter(restEvents, id);
    const treatHours = recoveredAfter(treatEvents, id);
    expect(treatHours).toBeGreaterThan(-1);
    expect(restHours === -1 || treatHours < restHours).toBe(true);
    // Medicine goes to the patient (some also spoils in store either way).
    expect(treated.economy().stock.medicine).toBeLessThan(resting.economy().stock.medicine);
    // Treated, the fever did less harm.
    const health = (sim: Simulation) => sim.survivors().find((s) => s.id === id)?.health ?? 0;
    expect(health(treated)).toBeGreaterThan(health(resting));
  });

  it('assigns bedridden survivors as patients while a healer is on hand', () => {
    const data = healthy();
    let sim = finished(newSim(data, 'patients'), 'healer', 1);
    sim = makeIll(sim, 'flux', 100);
    run(sim, HOUR + 1);
    const patient = sim.survivors()[0]!;
    const hut = sim.buildings().find((b) => b.type === 'healer')!;
    expect(patient.patientAt).toBe(hut.id);
  });
});

describe('diet', () => {
  it('counts the kinds of food served yesterday', () => {
    const data = healthy();
    let sim = newSim(data, 'diet');
    sim = rewrite(sim, (save) => {
      save.state.economy.stock.meat = 50_000;
      save.state.economy.stock.food = 50_000;
    });
    run(sim, toMidnight(sim));
    expect(sim.save().state.survivors.variety).toBeGreaterThanOrEqual(2);
  });
});

describe('saves from before health', () => {
  it('load with everyone well and the medicine skill unpractised', () => {
    const sim = newSim(gameData);
    const save = JSON.parse(JSON.stringify(sim.save())) as Record<string, unknown> & SaveGame;
    const old = save as unknown as {
      saveVersion: number;
      state: { survivors: Record<string, unknown> & { list: Record<string, unknown>[] } };
    };
    old.saveVersion = 2;
    delete old.state.survivors.foodsToday;
    delete old.state.survivors.variety;
    for (const s of old.state.survivors.list) {
      delete s.condition;
      delete s.patientAt;
      delete (s.experience as Record<string, unknown>).medicine;
    }
    const migrated = migrateSave(old, gameData);
    expect(migrated.state.survivors.variety).toBe(1);
    expect(migrated.state.survivors.foodsToday).toEqual([]);
    for (const s of migrated.state.survivors.list) {
      expect(s.condition).toBeNull();
      expect(s.patientAt).toBeNull();
      expect(s.experience.medicine).toBe(0);
    }
    expect(() => Simulation.load(old)).not.toThrow();
  });
});
