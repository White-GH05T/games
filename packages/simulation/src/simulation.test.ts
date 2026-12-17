import { asPlayerId, LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import { ticksPerDay } from './calendar.js';
import type { SimEvent } from './events.js';
import { Simulation } from './simulation.js';

const newSim = () =>
  new Simulation({ seed: 'test-seed', difficulty: 'normal', worldSize: 'small' });

let seq = 0;
const send = (sim: Simulation, command: Command, playerId = LOCAL_PLAYER_ID) =>
  sim.enqueue({ seq: ++seq, command, playerId });

const collectEvents = (sim: Simulation): SimEvent[] => sim.takeDelta()?.events.slice() ?? [];

describe('Simulation', () => {
  it('validates its configuration', () => {
    expect(() => new Simulation({ seed: '   ', difficulty: 'normal', worldSize: 'small' })).toThrow(
      /empty/,
    );
    expect(
      () => new Simulation({ seed: 'x'.repeat(65), difficulty: 'normal', worldSize: 'small' }),
    ).toThrow(/64/);
    expect(
      () =>
        new Simulation({
          seed: 'ok',
          difficulty: 'impossible' as unknown as 'normal',
          worldSize: 'small',
        }),
    ).toThrow(/difficulty/);
    expect(
      () =>
        new Simulation({
          seed: 'ok',
          difficulty: 'normal',
          worldSize: 'huge' as unknown as 'small',
        }),
    ).toThrow(/world size/);
  });

  it('generates its world and identifies it in the snapshot', () => {
    const sim = newSim();
    expect(sim.world.seed).toBe('test-seed');
    expect(sim.snapshot().world).toEqual({
      size: 'small',
      version: sim.world.version,
      hash: sim.world.hash,
    });
  });

  it('normalizes the seed', () => {
    expect(
      new Simulation({ seed: '  river  ', difficulty: 'easy', worldSize: 'small' }).snapshot().seed,
    ).toBe('river');
  });

  it('advances one tick per step', () => {
    const sim = newSim();
    for (let i = 0; i < 5; i++) sim.step();
    expect(sim.tick).toBe(5);
  });

  it('applies pause, resume and speed commands', () => {
    const sim = newSim();
    send(sim, { type: 'pause' });
    send(sim, { type: 'setSpeed', speed: 4 });
    sim.processCommands();
    expect(sim.paused).toBe(true);
    expect(sim.speed).toBe(4);
    send(sim, { type: 'resume' });
    sim.processCommands();
    expect(sim.paused).toBe(false);
  });

  it('rejects commands that do not apply, addressed to the issuing player', () => {
    const sim = newSim();
    const player = asPlayerId('p2');
    send(sim, { type: 'resume' }, player);
    sim.processCommands();
    const [event] = collectEvents(sim);
    expect(event).toMatchObject({
      type: 'commandRejected',
      playerId: player,
      command: 'resume',
      code: 'notApplicable',
    });
  });

  it('enforces the authorize hook', () => {
    const host = asPlayerId('host');
    const guest = asPlayerId('guest');
    const sim = new Simulation({
      seed: 'perm',
      difficulty: 'normal',
      worldSize: 'small',
      authorize: (playerId) => playerId === host,
    });
    send(sim, { type: 'pause' }, guest);
    sim.processCommands();
    expect(sim.paused).toBe(false);
    expect(collectEvents(sim)).toEqual([expect.objectContaining({ code: 'notPermitted' })]);
    send(sim, { type: 'pause' }, host);
    sim.processCommands();
    expect(sim.paused).toBe(true);
  });

  it('emits day and season events at boundaries', () => {
    const sim = newSim();
    const events: SimEvent[] = [];
    const ticksForTwoSeasons = ticksPerDay(sim.data) * sim.data.timing.daysPerSeason * 2;
    for (let i = 0; i < ticksForTwoSeasons; i++) {
      sim.step();
      events.push(...collectEvents(sim));
    }
    const days = events.filter((e) => e.type === 'dayStarted');
    const seasons = events.filter((e) => e.type === 'seasonStarted');
    expect(days.length).toBe(sim.data.timing.daysPerSeason * 2);
    expect(seasons.map((e) => e.type === 'seasonStarted' && e.season)).toEqual([
      'summer',
      'autumn',
    ]);
  });

  describe('deltas', () => {
    it('are null when nothing changed', () => {
      const sim = newSim();
      expect(sim.takeDelta()).toBeNull();
    });

    it('carry the tick, and the clock only when speed or pause changed', () => {
      const sim = newSim();
      // Let the survivors settle at the camp, away from an hour boundary.
      for (let i = 0; i < 200; i++) {
        sim.step();
        sim.takeDelta();
      }
      sim.step();
      expect(sim.takeDelta()).toEqual({ tick: 201, events: [] });
      send(sim, { type: 'setSpeed', speed: 2 });
      sim.processCommands();
      expect(sim.takeDelta()).toEqual({
        tick: 201,
        clock: { tick: 201, speed: 2, paused: false, skipping: false, autoSkip: false },
        events: [],
      });
    });
  });

  it('exposes a snapshot without hidden state', () => {
    const sim = newSim();
    expect(sim.snapshot()).toEqual({
      protocolVersion: 20,
      gameDataVersion: 19,
      seed: 'test-seed',
      difficulty: 'normal',
      age: 'primitive',
      world: { size: 'small', version: sim.world.version, hash: sim.world.hash },
      clock: { tick: 0, speed: 1, paused: false, skipping: false, autoSkip: false },
      economy: sim.economy(),
      buildings: sim.buildings(),
      survivors: sim.survivors(),
      weather: { kind: 'clear', since: 0 },
      packs: [],
      raids: [],
      assaults: [],
      cleared: [],
      explored: expect.any(Array),
      expeditions: [],
      sites: [],
      nodes: {},
    });
    expect(sim.snapshot().explored).toHaveLength((128 * 128) / 32);
    expect(sim.survivors()).toHaveLength(8);
    expect(sim.buildings()).toEqual([
      expect.objectContaining({ id: 1, type: 'camp', level: 1, construction: null }),
    ]);
  });
});

describe('determinism', () => {
  const script: [tick: number, command: Command][] = [
    [10, { type: 'setSpeed', speed: 2 }],
    [50, { type: 'pause' }],
    [50, { type: 'setSpeed', speed: 4 }],
    [51, { type: 'resume' }],
    [300, { type: 'pause' }],
    [301, { type: 'resume' }],
  ];

  const play = (seed: string): { hash: string; events: SimEvent[] } => {
    const sim = new Simulation({ seed, difficulty: 'hard', worldSize: 'small' });
    const events: SimEvent[] = [];
    let s = 0;
    for (let tick = 0; tick < 5000; tick++) {
      for (const [at, command] of script) {
        if (at === tick) sim.enqueue({ seq: ++s, command, playerId: LOCAL_PLAYER_ID });
      }
      if (sim.paused) sim.processCommands();
      else sim.step();
      events.push(...(sim.takeDelta()?.events ?? []));
    }
    return { hash: sim.hash(), events };
  };

  it('produces identical state and events for the same seed and commands', () => {
    const a = play('determinism');
    const b = play('determinism');
    expect(a.hash).toBe(b.hash);
    expect(a.events).toEqual(b.events);
  });

  it('produces a different state hash for a different seed', () => {
    expect(play('determinism').hash).not.toBe(play('determinism-2').hash);
  });
});
