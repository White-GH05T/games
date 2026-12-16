import { gameData, type BuildingId } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import { calendarAt, nextSunrise, ticksPerDay } from './calendar.js';
import type { SimEvent } from './events.js';
import { SimRunner } from './runner.js';
import { SAVE_VERSION, SaveError } from './save.js';
import { Simulation } from './simulation.js';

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

function place(sim: Simulation, type: BuildingId): void {
  const { x: sx, z: sz } = sim.world.start;
  for (let r = 3; r < 60; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (sim.checkPlacement(type, sx + dx, sz + dz, 0).ok) {
          send(sim, { type: 'placeBuilding', building: type, x: sx + dx, z: sz + dz, rotation: 0 });
          return;
        }
      }
    }
  }
  throw new Error(`no site for ${type}`);
}

/** A game with some history: buildings, work, weather and a few days gone by. */
function playedGame(): Simulation {
  const sim = new Simulation({ seed: 'save-test', difficulty: 'normal', worldSize: 'small' });
  place(sim, 'woodcutter');
  place(sim, 'field');
  run(sim, ticksPerDay(gameData) * 2 + 137);
  return sim;
}

/** What storage gives back: the save after a trip through JSON text. */
const throughStorage = (sim: Simulation): unknown => JSON.parse(JSON.stringify(sim.save()));

describe('saving and loading', () => {
  it('restores a game that then plays on exactly as if it had never stopped', () => {
    const original = playedGame();
    const text = JSON.stringify(original.save());
    const loaded = Simulation.load(JSON.parse(text));

    expect(loaded.hash()).toBe(original.hash());
    expect(loaded.snapshot()).toEqual(original.snapshot());

    // Both carry on, including random events and new commands, in lockstep.
    for (const sim of [original, loaded]) {
      place(sim, 'shelter');
      run(sim, ticksPerDay(gameData) * 3);
    }
    expect(loaded.hash()).toBe(original.hash());
    expect(loaded.tick).toBe(original.tick);
    // A small world after a few days stays far below browser storage limits.
    expect(text.length).toBeLessThan(500_000);
  });

  it('refuses saves it cannot load, with a reason', () => {
    const save = throughStorage(playedGame()) as Record<string, unknown>;
    const state = save.state as Record<string, unknown>;
    const fail = (value: unknown) => () => Simulation.load(value);

    expect(fail(null)).toThrow(SaveError);
    expect(fail({ saveVersion: 1 })).toThrow('damaged');
    expect(fail({ ...save, saveVersion: SAVE_VERSION + 1 })).toThrow('newer version');
    expect(fail({ ...save, saveVersion: 0 })).toThrow('too old');
    expect(fail({ ...save, world: { ...(save.world as object), hash: 'other' } })).toThrow(
      'different world generator',
    );
    const buildings = state.buildings as { list: { type: string }[] };
    const renamed = {
      ...buildings,
      list: buildings.list.map((b, i) => (i === 0 ? { ...b, type: 'castle' } : b)),
    };
    expect(fail({ ...save, state: { ...state, buildings: renamed } })).toThrow('no longer has');
  });
});

describe('skipping the night', () => {
  const atNight = () => {
    const sim = new Simulation({ seed: 'night', difficulty: 'normal', worldSize: 'small' });
    while (calendarAt(sim.tick, gameData).isDaylight) sim.step();
    sim.takeDelta();
    return sim;
  };

  it('is refused by day', () => {
    const sim = new Simulation({ seed: 'night', difficulty: 'normal', worldSize: 'small' });
    send(sim, { type: 'skipNight' });
    const events = run(sim, 1);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'commandRejected', command: 'skipNight' }),
    );
    expect(sim.skipping).toBe(false);
  });

  it('fast-forwards to sunrise, playing out the same night as waiting would', () => {
    const skipped = atNight();
    const waited = atNight();
    const sunrise = nextSunrise(skipped.tick, gameData);
    expect(calendarAt(sunrise, gameData)).toMatchObject({ isDaylight: true, minute: 0 });

    const runner = new SimRunner(skipped);
    send(skipped, { type: 'skipNight' });
    expect(runner.update(0)?.clock).toMatchObject({ skipping: true, autoSkip: false });
    expect(skipped.skipping).toBe(true);

    // At 1× a night takes minutes; skipping takes a few seconds of real time.
    let ms = 0;
    while (skipped.skipping && ms < 10_000) {
      runner.update(25);
      ms += 25;
    }
    expect(skipped.tick).toBe(sunrise);
    expect(ms).toBeLessThan(5_000);
    expect(calendarAt(skipped.tick, gameData).isDaylight).toBe(true);

    // Same seed, same night: identical to stepping through it tick by tick.
    run(waited, sunrise - waited.tick);
    expect(skipped.hash()).toBe(waited.hash());
  });

  it('skips every night once auto-skip is on, until it is turned off', () => {
    const sim = new Simulation({ seed: 'night', difficulty: 'normal', worldSize: 'small' });
    send(sim, { type: 'setAutoSkipNight', enabled: true });
    run(sim, 1);
    expect(sim.skipping).toBe(false); // daytime: nothing to skip yet
    const nights = (ticks: number) => {
      let started = 0;
      let wasSkipping = sim.skipping;
      for (let i = 0; i < ticks; i++) {
        sim.step();
        sim.takeDelta();
        if (sim.skipping && !wasSkipping) started++;
        wasSkipping = sim.skipping;
        // Never skipping by day, always at night.
        expect(sim.skipping).toBe(!calendarAt(sim.tick, gameData).isDaylight);
      }
      return started;
    };
    expect(nights(2 * ticksPerDay(gameData))).toBe(2);
    send(sim, { type: 'setAutoSkipNight', enabled: false });
    run(sim, 1);
    expect(sim.save().state.autoSkipNight).toBe(false);
    run(sim, ticksPerDay(gameData));
    expect(sim.skipping).toBe(false);
  });

  it('stops when the game is paused', () => {
    const sim = atNight();
    const runner = new SimRunner(sim);
    send(sim, { type: 'skipNight' });
    runner.update(100);
    send(sim, { type: 'pause' });
    runner.update(100);
    expect(sim.skipping).toBe(false);
    expect(sim.paused).toBe(true);
  });
});
