import { describe, expect, it } from 'vitest';
import { gameData, type GameData } from './game-data.js';
import { BUILDING_IDS, PROFESSION_IDS, RESOURCE_IDS, SKILL_IDS } from './ids.js';
import { validateGameData } from './validate.js';

describe('built-in game data', () => {
  it('is valid', () => {
    expect(validateGameData(gameData)).toEqual([]);
  });

  it('defines every resource required by the design', () => {
    expect(Object.keys(gameData.resources).sort()).toEqual([...RESOURCE_IDS].sort());
  });

  it('defines every building, with the camp as the only one players cannot build', () => {
    expect(Object.keys(gameData.buildings).sort()).toEqual([...BUILDING_IDS].sort());
    expect(Object.values(gameData.buildings).filter((b) => !b.buildable)).toHaveLength(1);
  });

  it('gives every skill and profession a definition, and every trade a skill', () => {
    expect(Object.keys(gameData.skills).sort()).toEqual([...SKILL_IDS].sort());
    expect(Object.keys(gameData.professions).sort()).toEqual([...PROFESSION_IDS].sort());
    for (const def of Object.values(gameData.buildings)) {
      if (def.levels.some((l) => l.workers > 0)) expect(def.profession).toBeDefined();
    }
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

describe('world definitions', () => {
  const clone = (): GameData => structuredClone(gameData) as GameData;

  it('rejects out-of-order elevation levels', () => {
    const data = clone();
    (data.worldGen.levels as { rocky: number }).rocky = 0.1;
    expect(
      validateGameData(data).some((i) => i.includes('levels must be strictly increasing')),
    ).toBe(true);
  });

  it('rejects world sizes that do not fit render chunks', () => {
    const data = clone();
    (data.worldGen.sizes as { small: number }).small = 100;
    expect(validateGameData(data).some((i) => i.startsWith('worldGen.sizes.small'))).toBe(true);
  });

  it('rejects land vegetation on water and fish on land', () => {
    const data = clone();
    (data.worldGen as { vegetation: unknown[] }).vegetation = [
      { biome: 'lake', node: 'oak', density: 0.1 },
      { biome: 'forest', node: 'fishShoal', density: 0.1 },
    ];
    const issues = validateGameData(data);
    expect(issues).toContain('worldGen.vegetation[0]: "oak" does not belong on "lake"');
    expect(issues).toContain('worldGen.vegetation[1]: "fishShoal" does not belong on "forest"');
  });

  it('rejects vegetation densities above 100% for a biome', () => {
    const data = clone();
    (data.worldGen as { vegetation: unknown[] }).vegetation = [
      { biome: 'forest', node: 'oak', density: 0.7 },
      { biome: 'forest', node: 'berryBush', density: 0.5 },
    ];
    expect(validateGameData(data)).toContain(
      'worldGen.vegetation: densities for "forest" sum to more than 1',
    );
  });

  it('rejects points of interest on water', () => {
    const data = clone();
    (data.poiKinds.ruins as { biomes: string[] }).biomes = ['lake'];
    expect(validateGameData(data)).toContain(
      'poiKinds.ruins: cannot be placed on water biome "lake"',
    );
  });

  it('rejects starting stockpiles that do not fit in camp storage', () => {
    const data = clone();
    (data.buildings.camp.levels[0]!.storage as Record<string, number>).granary = 10;
    expect(validateGameData(data).some((i) => i.includes('need granary storage'))).toBe(true);
  });

  it('rejects unordered meal hours and unknown heating fuels', () => {
    const data = clone();
    (data.economy.needs as { mealHours: number[] }).mealHours = [12, 7];
    (data.economy.heating as { fuels: string[] }).fuels = ['peat'];
    const issues = validateGameData(data);
    expect(issues.some((i) => i.includes('mealHours'))).toBe(true);
    expect(issues).toContain('economy.heating.fuels: unknown resource "peat"');
  });

  it('rejects buildings whose workers and production disagree, and buildable camps', () => {
    const data = clone();
    const hut = data.buildings.woodcutter.levels[0] as { workers: number };
    hut.workers = 0;
    (data.buildings.camp as { buildable: boolean }).buildable = true;
    const issues = validateGameData(data);
    expect(issues).toContain(
      'buildings.woodcutter.levels[0]: buildings have workers exactly when they produce something',
    );
    expect(issues).toContain('buildings.camp: the starting camp must not be buildable');
  });

  it('rejects a camp that claims no land and upgrades that claim less', () => {
    const data = structuredClone(gameData) as GameData;
    delete (data.buildings.camp.levels[0] as { claim?: number }).claim;
    (data.buildings.outpost.levels[1] as { claim?: number }).claim = 4;
    const issues = validateGameData(data);
    expect(issues).toContain('buildings.camp: every level must claim land');
    expect(issues).toContain('buildings.outpost: an upgrade must not claim less land');
  });

  it('rejects water collectors that can be placed away from water, and bad work hours', () => {
    const data = clone();
    (data.buildings.waterCollector as { placement: object }).placement = {};
    (data.construction as { workHours: object }).workHours = { start: 18, end: 7 };
    const issues = validateGameData(data);
    expect(issues).toContain(
      'buildings.waterCollector.levels[0]: water collectors must be placed near water',
    );
    expect(issues.some((i) => i.startsWith('construction.workHours'))).toBe(true);
  });

  it('rejects jobs without a trade, bad survivor rules and duplicate names', () => {
    const data = clone();
    delete (data.buildings.quarry as { profession?: string }).profession;
    (data.buildings.forager as { profession?: string }).profession = 'builder';
    (data.survivors.needs as { bedtimeHour: number }).bedtimeHour = 17;
    (data.survivors.needs as { rested: number }).rested = 10;
    (data.survivors as { names: string[] }).names.push('Ada');
    const issues = validateGameData(data);
    expect(issues).toContain(
      'buildings.quarry.levels[0]: buildings with jobs must name the profession of their workers',
    );
    expect(issues).toContain('buildings.forager: "builder" is not a building trade');
    expect(issues).toContain('survivors.needs: survivors must be awake through the working hours');
    expect(issues).toContain('survivors: needs.exhausted must be below needs.rested');
    expect(issues).toContain('survivors.names: duplicate names');
  });

  it('keeps armour to walls and towers off open ground', () => {
    const data = clone();
    (data.buildings.granary.levels[0] as { armour?: number }).armour = 0.5;
    (data.buildings.stockpileYard.levels[0] as { tower?: unknown }).tower = {
      ...data.buildings.watchtower.levels[0]!.tower,
    };
    const issues = validateGameData(data);
    expect(issues).toContain('buildings.granary.levels[0]: only walls and gates have armour');
    expect(issues).toContain(
      'buildings.stockpileYard.levels[0]: a watchtower cannot be walked through',
    );
  });
  it('rejects a season without weather and inverted spell lengths', () => {
    const data = clone();
    (data.weather.seasons as Record<string, object>).winter = {};
    (data.weather.kinds.storm as { hours: object }).hours = { min: 10, max: 3 };
    const issues = validateGameData(data);
    expect(issues).toContain('weather.seasons.winter: needs at least one kind of weather');
    expect(issues).toContain('weather.kinds.storm.hours: hours.min must not exceed hours.max');
  });
  it('rejects a crop that yields no food and an overfull pen', () => {
    const data = clone();
    (data.crops.wheat as { resource: string }).resource = 'wood';
    const pen = data.buildings.pen.levels[0]!.production as { startingAnimals: number };
    pen.startingAnimals = 99;
    const issues = validateGameData(data);
    expect(issues).toContain('crops.wheat: must yield a food resource');
    expect(issues).toContain('buildings.pen.levels[0]: startingAnimals exceeds capacity');
  });
});
