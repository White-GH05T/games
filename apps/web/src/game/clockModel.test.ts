import { describe, expect, it } from 'vitest';
import { gameData } from '@frontier/game-data';
import { createEconomy, economyView, type SimSnapshot } from '@frontier/simulation';
import { ClockModel } from './clockModel';

const snapshot: SimSnapshot = {
  protocolVersion: 5,
  gameDataVersion: 5,
  seed: 's',
  difficulty: 'normal',
  age: 'primitive',
  world: { size: 'small', version: 1, hash: '00000000000000' },
  clock: { tick: 100, speed: 1, paused: false },
  economy: economyView(createEconomy('normal', gameData, 1)),
  buildings: [],
  survivors: [],
  weather: { kind: 'clear', since: 0 },
  nodes: {},
};

describe('ClockModel', () => {
  it('extrapolates between deltas at the current speed, within a bounded lead', () => {
    const model = new ClockModel(snapshot, 10, 0);
    expect(model.estimateTick(50)).toBeCloseTo(100.5);
    expect(model.estimateTick(10_000)).toBeCloseTo(102.5); // capped at 0.25 s of lead
  });

  it('snaps to authoritative ticks and keeps speed/pause from the last clock', () => {
    const model = new ClockModel(snapshot, 10, 0);
    model.apply({ tick: 104, events: [] }, 400);
    expect(model.current).toEqual({ tick: 104, speed: 1, paused: false });
    model.apply({ tick: 104, clock: { tick: 104, speed: 4, paused: true }, events: [] }, 500);
    expect(model.estimateTick(900)).toBe(104);
  });
});
