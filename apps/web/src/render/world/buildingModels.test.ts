import { BUILDING_IDS, gameData } from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import { buildingModel, modelKey, siteStage, statusMarker } from './buildingModels';

describe('building models', () => {
  it('builds a model for every building, level, construction stage and marker', () => {
    for (const type of BUILDING_IDS) {
      const def = gameData.buildings[type];
      for (let level = 0; level <= def.levels.length; level++) {
        for (const site of level === 0 ? ([0, 1, 2] as const) : ([null, 0] as const)) {
          const model = buildingModel({
            type,
            width: def.footprint.width,
            depth: def.footprint.depth,
            level,
            site,
            marker: level === 1 ? 'warning' : null,
          });
          const positions = model.positions ?? [];
          expect(positions.length, `${type} L${level}`).toBeGreaterThan(0);
          expect(model.colors?.length).toBe((positions.length / 3) * 4);
          // Stays within (roughly) its footprint.
          for (let i = 0; i < positions.length; i += 3) {
            expect(Math.abs(positions[i] as number)).toBeLessThan(def.footprint.width / 2 + 0.5);
            expect(Math.abs(positions[i + 2] as number)).toBeLessThan(
              def.footprint.depth / 2 + 0.5,
            );
          }
        }
      }
    }
  });

  it('only changes its key when what it shows changes', () => {
    const spec = { type: 'shelter', width: 2, depth: 2, level: 0, site: 0, marker: null } as const;
    expect(modelKey(spec)).toBe(modelKey({ ...spec }));
    expect(modelKey(spec)).not.toBe(modelKey({ ...spec, site: 1 }));
    expect(siteStage(0, 8000)).toBe(0);
    expect(siteStage(3000, 8000)).toBe(1);
    expect(siteStage(7999, 8000)).toBe(2);
    expect(statusMarker('operating')).toBeNull();
    expect(statusMarker('exhausted')).toBe('danger');
  });
});
