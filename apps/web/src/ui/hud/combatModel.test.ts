import { gameData, RESOURCE_IDS, type ResourceId } from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import { armsText, sightedText } from './combatModel';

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
