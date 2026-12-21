import { Simulation } from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import {
  deleteSave,
  describeSaveDate,
  listSaves,
  readSave,
  SaveStorageError,
  writeSave,
  type SaveStorage,
} from './saves';

function memoryStorage(limit = Infinity): SaveStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      const used = [...items].reduce((n, [k, v]) => n + (k === key ? 0 : v.length), 0);
      if (used + value.length > limit) throw new DOMException('full', 'QuotaExceededError');
      items.set(key, value);
    },
    removeItem: (key) => void items.delete(key),
  };
}

const sim = new Simulation({ seed: 'slots', difficulty: 'hard', worldSize: 'small' });
for (let i = 0; i < 50; i++) sim.step();

describe('saved games', () => {
  it('stores, lists newest first, reads back and deletes', () => {
    const storage = memoryStorage();
    writeSave('a', sim.save(), 1000, storage);
    writeSave('b', sim.save(), 2000, storage);
    writeSave('a', sim.save(), 3000, storage); // a game saves over its own slot

    const saves = listSaves(storage);
    expect(saves.map((s) => s.id)).toEqual(['a', 'b']);
    expect(saves[0]).toMatchObject({
      seed: 'slots',
      difficulty: 'hard',
      worldSize: 'small',
      tick: 50,
      survivors: sim.survivors().length,
      buildings: 1,
      food: expect.any(Number) as number,
      savedAt: 3000,
    });

    const loaded = Simulation.load(readSave('a', storage));
    expect(loaded.hash()).toBe(sim.hash());

    deleteSave('a', storage);
    expect(listSaves(storage).map((s) => s.id)).toEqual(['b']);
    expect(readSave('a', storage)).toBeNull();
  });

  it('reports a full browser storage clearly', () => {
    const storage = memoryStorage(100);
    expect(() => writeSave('a', sim.save(), 1, storage)).toThrow(SaveStorageError);
    expect(listSaves(storage)).toEqual([]);
  });

  it('survives damaged or missing storage', () => {
    const storage = memoryStorage();
    storage.setItem('frontier.saves.v1', '{not json');
    storage.setItem('frontier.save.x', '{not json');
    expect(listSaves(storage)).toEqual([]);
    expect(readSave('x', storage)).toBeNull();
    expect(listSaves(null)).toEqual([]);
    expect(() => writeSave('a', sim.save(), 1, null)).toThrow('does not allow saving');
  });

  it('describes the in-game date', () => {
    expect(describeSaveDate(0)).toBe('Spring · day 1 · year 1');
  });
});
