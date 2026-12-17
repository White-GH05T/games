import { gameData, RESOURCE_IDS, type ResourceId } from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import { armsText, assaultNotice, lairStatus, sightedText } from './combatModel';

const stock = (o: Partial<Record<ResourceId, number>>) =>
  ({ ...Object.fromEntries(RESOURCE_IDS.map((id) => [id, 0])), ...o }) as Record<
    ResourceId,
    number
  >;

describe('combat model', () => {
  it('names the arms the stores hold, best first', () => {
    expect(armsText(gameData, stock({}))).toBeNull();
    expect(armsText(gameData, stock({ tools: 5000 }))).toBe('axes and picks');
    expect(armsText(gameData, stock({ tools: 5000, steel: 1000, iron: 500 }))).toBe(
      'steel blades and axes and picks',
    );
    expect(sightedText(gameData, stock({}))).toContain('no tools, iron or steel');
    expect(sightedText(gameData, stock({ iron: 2000 }))).toContain('They take up iron spears');
  });
});

describe('lairs', () => {
  const den = { id: 3, kind: 'wolfDen', x: 1, z: 1 } as const;
  const ruin = { id: 4, kind: 'ruins', x: 2, z: 2 } as const;
  const party = { id: 7, poi: 3, members: [1, 2, 3], stage: 'marching', foes: 5 } as const;

  it('says where a lair stands', () => {
    expect(lairStatus(gameData, ruin as never, [], [])).toBeNull();
    expect(lairStatus(gameData, den as never, [], [])).toMatchObject({
      cleared: false,
      assault: null,
      text: 'Held by wolves. Send fighters to clear it for good.',
    });
    expect(lairStatus(gameData, den as never, [party], [])?.text).toBe(
      'A party of 3 fighters is marching on it',
    );
    expect(lairStatus(gameData, den as never, [{ ...party, stage: 'fighting' }], [])?.text).toBe(
      'A party of 3 fighters is fighting there: 5 wolves still standing',
    );
    expect(lairStatus(gameData, den as never, [], [3])).toMatchObject({ cleared: true });
  });

  it('tells how an attack ended', () => {
    const cleared = assaultNotice(gameData, {
      kind: 'banditCamp',
      outcome: 'cleared',
      fighters: 5,
      lost: 1,
      goods: { tools: 8000 },
    });
    expect(cleared.title).toBe('The bandit camp is cleared');
    expect(cleared.body).toContain('They bring home 8 tools.');
    expect(cleared.body).toContain('1 of the 5 did not come back.');
    expect(
      assaultNotice(gameData, {
        kind: 'wolfDen',
        outcome: 'beaten',
        fighters: 2,
        lost: 0,
        goods: {},
      }).title,
    ).toBe('The attack on the wolf den failed');
  });
});
