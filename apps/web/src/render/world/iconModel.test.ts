import { gameData } from '@frontier/game-data';
import type { BuildingView } from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import { ICON_CELLS } from './iconAtlas';
import {
  buildingIcons,
  campIcons,
  producedResource,
  progressStep,
  PROGRESS_STEPS,
  survivorIcon,
} from './iconModel';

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

describe('floating icons', () => {
  it('names the resource a working building produces', () => {
    expect(producedResource(view({}), gameData)).toBe('wood');
    expect(producedResource(view({ type: 'quarry' }), gameData)).toBe('stone');
    expect(producedResource(view({ type: 'waterCollector' }), gameData)).toBe('water');
  });

  it('shows a problem first, and production only while staffed and working', () => {
    expect(buildingIcons(view({}), gameData)).toEqual([
      { id: 'noWorkers', role: 'alert' },
      { id: 'workers0of2', role: 'detail' },
    ]);
    expect(buildingIcons(view({ status: 'operating', workers: 1 }), gameData)).toEqual([
      { id: 'wood', role: 'info' },
      { id: 'workers1of2', role: 'detail' },
    ]);
    expect(buildingIcons(view({ status: 'storageFull', workers: 2 }), gameData)[0]).toEqual({
      id: 'storageFull',
      role: 'alert',
    });
  });

  it('tracks construction progress in steps', () => {
    const site = view({
      status: 'constructing',
      construction: { targetLevel: 1, progress: 30, required: 60 },
    });
    expect(buildingIcons(site, gameData)).toEqual([
      { id: `progress${PROGRESS_STEPS / 2}`, role: 'info' },
    ]);
    expect(progressStep(0, 60)).toBe(0);
    expect(progressStep(60, 60)).toBe(PROGRESS_STEPS - 1);
    const stalled = buildingIcons({ ...site, status: 'waitingForBuilders' }, gameData);
    expect(stalled.map((i) => i.id)).toEqual(['warning', `progress${PROGRESS_STEPS / 2}`]);
  });

  it('warns at the camp when food or water runs short', () => {
    expect(campIcons(1, 10).map((i) => i.id)).toEqual(['foodShort']);
    expect(campIcons(5, 0).map((i) => i.id)).toEqual(['waterShort']);
    expect(campIcons(5, 5).every((i) => i.role !== 'alert')).toBe(true);
    expect(campIcons(null, null).every((i) => i.role !== 'alert')).toBe(true);
  });

  it('marks unwell and sleeping survivors', () => {
    expect(survivorIcon({ condition: null, task: 'sleeping' })).toBe('sleep');
    expect(survivorIcon({ condition: null, task: 'idle' })).toBeNull();
  });

  it('has an atlas cell for every icon it can ask for', () => {
    const types = Object.keys(gameData.buildings) as (keyof typeof gameData.buildings)[];
    const statuses = [
      'noWorkers',
      'operating',
      'storageFull',
      'missingInputs',
      'exhausted',
      'growing',
    ] as const;
    for (const type of types) {
      for (const status of statuses) {
        for (const icon of buildingIcons(
          view({ type, status, workers: 1, workerTarget: 9 }),
          gameData,
        )) {
          expect(ICON_CELLS.has(icon.id), `${type}/${status}: ${icon.id}`).toBe(true);
        }
      }
    }
    for (const icon of [...campIcons(0, 0), ...campIcons(9, 9)]) {
      expect(ICON_CELLS.has(icon.id)).toBe(true);
    }
  });
});
