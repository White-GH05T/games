import { gameData, type SeasonDef } from '@frontier/game-data';
import {
  createEconomy,
  economyView,
  nightFuel,
  recordFlow,
  rollLedger,
} from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import {
  formatAmount,
  ledgerRows,
  supplyOutlook,
  usedSources,
  visibleResources,
} from './economyModel';

const season = (id: string) => gameData.seasons.find((s) => s.id === id) as SeasonDef;

describe('economy HUD model', () => {
  it('formats milli-units compactly', () => {
    expect(formatAmount(0)).toBe('0');
    expect(formatAmount(0, true)).toBe('±0');
    expect(formatAmount(2_500)).toBe('2.5');
    expect(formatAmount(84_000)).toBe('84');
    expect(formatAmount(-5_333, true)).toBe('−5.3');
    expect(formatAmount(1_000, true)).toBe('+1');
    expect(formatAmount(1_250_000)).toBe('1.3k');
    expect(formatAmount(42_000_000)).toBe('42k');
  });

  it('shows held and primitive resources but hides later ones that are empty', () => {
    const view = economyView(createEconomy('normal', gameData, 1));
    const visible = visibleResources(view, gameData);
    expect(visible).toContain('wood');
    expect(visible).toContain('food');
    expect(visible).not.toContain('steel');
  });

  it('estimates days of supply at the current rates', () => {
    const view = economyView(createEconomy('normal', gameData, 1));
    const [food, water, heat] = supplyOutlook(view, gameData, season('spring'), 'normal');
    const { startingResources, startingSurvivors } = gameData.difficulties.normal;
    const nutrition = (startingResources.food ?? 0) * (gameData.resources.food.nutrition ?? 0);
    expect(food?.days).toBe(Math.floor(nutrition / (startingSurvivors * 6)));
    expect(water?.days).toBe(Math.floor((startingResources.water ?? 0) / (startingSurvivors * 2)));
    expect(heat?.dailyUse).toBe(Math.round(nightFuel(season('spring'), 'clear', gameData) * 1000));
    // Colder weather burns more.
    const [, , snap] = supplyOutlook(view, gameData, season('spring'), 'normal', 'coldSnap');
    expect(snap!.dailyUse).toBeGreaterThan(heat!.dailyUse);
  });

  it('lists ledger rows with today and yesterday', () => {
    const economy = createEconomy('normal', gameData, 1);
    recordFlow(economy.ledger, 'food', 'meals', -2_000);
    rollLedger(economy.ledger, 2);
    recordFlow(economy.ledger, 'food', 'spoilage', -500);
    const view = economyView(economy);
    const food = ledgerRows(view).find((r) => r.resource === 'food');
    expect(food).toMatchObject({ today: -500, yesterday: -2_000, bySource: { spoilage: -500 } });
    expect(usedSources(view.today)).toEqual(['spoilage']);
  });
});
