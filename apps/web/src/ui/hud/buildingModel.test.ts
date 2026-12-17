import { BUILDING_IDS, gameData } from '@frontier/game-data';
import {
  createEconomy,
  economyView,
  type BuildingStatus,
  type BuildingView,
} from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import {
  STATUS_INFO,
  buildMenu,
  costLines,
  countByType,
  describeLevel,
  describeProduction,
  formatCost,
  labour,
  nextLevel,
} from './buildingModel';

const view = (overrides: Partial<BuildingView>): BuildingView => ({
  id: 2,
  type: 'woodcutter',
  x: 0,
  z: 0,
  rotation: 0,
  level: 1,
  construction: null,
  workers: 0,
  workerTarget: 2,
  builders: 0,
  health: 120,
  maxHealth: 120,
  status: 'noWorkers',
  ...overrides,
});

describe('building HUD model', () => {
  it('offers every buildable building, grouped by category, and never the camp', () => {
    const offered = buildMenu(gameData).flatMap((g) => g.buildings.map((b) => b.id));
    expect(offered).not.toContain('camp');
    expect(offered.sort()).toEqual(BUILDING_IDS.filter((id) => id !== 'camp').sort());
    expect(buildMenu(gameData)[0]?.category).toBe('housing');
  });

  it('scales costs by difficulty and checks them against the stockpile', () => {
    const economy = economyView(createEconomy('normal', gameData, 1));
    const normal = costLines(gameData, gameData.buildings.woodcutter, 1, 'normal', economy);
    expect(normal).toEqual([
      { resource: 'wood', name: 'Wood', amount: 15_000, affordable: true },
      { resource: 'stone', name: 'Stone', amount: 5_000, affordable: true },
    ]);
    expect(formatCost(normal)).toBe('15 wood, 5 stone');
    const easy = costLines(gameData, gameData.buildings.woodcutter, 1, 'easy', null);
    expect(easy[0]).toMatchObject({ amount: 12_000, affordable: false });
    expect(formatCost([])).toBe('Free');
  });

  it('describes what each kind of production does', () => {
    const gather = gameData.buildings.woodcutter.levels[0]!.production!;
    expect(describeProduction(gameData, gather)).toBe(
      'Gathers wood from oak tree or pine tree within 8 tiles · 1.5 per worker-hour',
    );
    const craft = gameData.buildings.toolWorkshop.levels[0]!.production!;
    expect(describeProduction(gameData, craft)).toBe(
      'Makes 1 tools from 2 wood + 1 stone every 4 worker-hours',
    );
    const lines = describeLevel(gameData, gameData.buildings.stockpileYard.levels[0]!);
    expect(lines).toContain('Stores 300 stockpile');
  });

  it('says how much land an outpost claims', () => {
    const [first, second] = gameData.buildings.outpost.levels;
    expect(describeLevel(gameData, first!)).toContain('Claims the land 12 tiles around');
    expect(describeLevel(gameData, second!)).toContain('Claims the land 16 tiles around');
  });

  it('says what walls and watchtowers do against raiders', () => {
    const [palisade, stone] = gameData.buildings.palisade.levels;
    expect(describeLevel(gameData, palisade!)).toContain('Raiders must break through it');
    expect(describeLevel(gameData, stone!)).toContain(
      'Raiders must break through it · shrugs off 60% of their blows',
    );
    expect(describeLevel(gameData, gameData.buildings.watchtower.levels[0]!)).toContain(
      'A crew of 2 shoots at raiders up to 9 tiles away',
    );
    const [guardhouse, barracks] = gameData.buildings.guardhouse.levels;
    expect(describeLevel(gameData, guardhouse!).join(' ')).toContain('Guards drill here');
    expect(describeLevel(gameData, barracks!)).toContain('4 jobs');
  });

  it('counts workers, idle survivors and beds', () => {
    const buildings = [
      view({ id: 1, type: 'camp', level: 1, workers: 0, status: 'passive' }),
      view({ workers: 2 }),
      view({
        id: 3,
        type: 'shelter',
        level: 0,
        construction: { targetLevel: 1, progress: 0, required: 8000 },
      }),
    ];
    expect(labour(gameData, buildings, 8)).toEqual({
      survivors: 8,
      workers: 2,
      builders: 0,
      idle: 6,
      housing: gameData.buildings.camp.levels[0]!.housing,
    });
  });

  it('knows when a building can be upgraded', () => {
    expect(nextLevel(gameData, view({}))?.name).toBe('Logging camp');
    expect(nextLevel(gameData, view({ type: 'quarry', level: 2 }))).toBeUndefined();
  });

  it('explains every status', () => {
    const statuses: BuildingStatus[] = [
      'constructing',
      'waitingForBuilders',
      'operating',
      'noWorkers',
      'exhausted',
      'missingInputs',
      'storageFull',
      'unreachable',
      'passive',
    ];
    for (const status of statuses) expect(STATUS_INFO[status].label).toBeTruthy();
  });
});

describe('countByType', () => {
  it('counts standing buildings and first constructions separately', () => {
    const counts = countByType([
      view({ id: 1, type: 'camp', level: 1 }),
      view({ id: 2, type: 'shelter', level: 1 }),
      view({ id: 3, type: 'shelter', level: 2 }),
      view({ id: 4, type: 'shelter', level: 0 }),
    ]);
    expect(counts.get('shelter')).toEqual({ built: 2, underway: 1 });
    expect(counts.get('camp')).toEqual({ built: 1, underway: 0 });
    expect(counts.get('farm' as never)).toBeUndefined();
  });
});
