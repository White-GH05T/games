import { describe, expect, it } from 'vitest';
import { gameData, type GameData } from './game-data.js';
import { RESOURCE_IDS } from './ids.js';
import { validateGameData } from './validate.js';

describe('built-in game data', () => {
  it('is valid', () => {
    expect(validateGameData(gameData)).toEqual([]);
  });

  it('defines every resource required by the design', () => {
    expect(Object.keys(gameData.resources).sort()).toEqual([...RESOURCE_IDS].sort());
  });

  it('orders difficulties from most to least forgiving', () => {
    const { easy, normal, hard } = gameData.difficulties;
    expect(easy.modifiers.production).toBeGreaterThan(normal.modifiers.production);
    expect(hard.modifiers.production).toBeLessThan(normal.modifiers.production);
    expect(easy.startingSurvivors).toBeGreaterThan(hard.startingSurvivors);
    expect(hard.modifiers.threatStrength).toBeGreaterThan(easy.modifiers.threatStrength);
  });
});

describe('validateGameData', () => {
  const clone = (): GameData => structuredClone(gameData) as GameData;

  it('reports a resource whose id does not match its key', () => {
    const data = clone();
    (data.resources.wood as { id: string }).id = 'stone';
    expect(validateGameData(data)).toContain('resources.wood: id "stone" does not match its key');
  });

  it('reports schema violations with a path', () => {
    const data = clone();
    (data.resources.iron as { baseValue: number }).baseValue = -5;
    expect(validateGameData(data).some((i) => i.startsWith('resources.iron.baseValue'))).toBe(true);
  });

  it('reports unknown resources in starting stockpiles', () => {
    const data = clone();
    (data.difficulties.normal.startingResources as Record<string, number>)['gold'] = 5;
    expect(validateGameData(data)).toContain(
      'difficulties.normal.startingResources: unknown resource "gold"',
    );
  });

  it('reports food without nutrition', () => {
    const data = clone();
    delete (data.resources.meat as { nutrition?: number }).nutrition;
    expect(validateGameData(data)).toContain(
      'resources.meat: food resources must define nutrition',
    );
  });

  it('reports a day length that does not divide into ticks', () => {
    const data = clone();
    (data.timing as { gameSecondsPerTick: number }).gameSecondsPerTick = 7;
    expect(validateGameData(data).some((i) => i.startsWith('timing'))).toBe(true);
  });

  it('reports seasons out of order', () => {
    const data = clone();
    (data as { seasons: GameData['seasons'] }).seasons = [...gameData.seasons].reverse();
    expect(validateGameData(data).some((i) => i.startsWith('seasons: expected order'))).toBe(true);
  });
});
