import { gameData } from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import { buildingLabel, compassDirection, edgePoint, threatLabel } from './overlayModel';

const EDGE = { top: 90, bottom: 80, side: 20 };

describe('world overlay labels', () => {
  it('names a building with how it is staffed', () => {
    const hut = {
      type: 'woodcutter',
      level: 1,
      construction: null,
      workers: 1,
      status: 'operating',
    } as const;
    expect(buildingLabel(gameData, hut)).toEqual({
      text: "Woodcutter's hut · 1/2 workers",
      tone: null,
    });
    const site = {
      type: 'shelter',
      level: 0,
      construction: { targetLevel: 1, progress: 50, required: 200 },
      workers: 0,
      status: 'constructing',
    } as const;
    expect(buildingLabel(gameData, site).text).toBe('Shelter · being built 25%');
    expect(buildingLabel(gameData, { ...hut, status: 'noWorkers', workers: 0 }).tone).toBe(
      'warning',
    );
  });

  it('counts raiders and wolves and says what they are doing', () => {
    expect(threatLabel('raid', 3, 'fighting', false)).toEqual({
      text: '⚔ 3 bandits attacking',
      tone: 'danger',
    });
    expect(threatLabel('raid', 1, 'fleeing', false).tone).toBe('warning');
    expect(threatLabel('wolves', 4, null, true).text).toBe('🐺 4 wolves hunting');
  });

  it('pins markers for out-of-view threats to the screen edge, pointing at them', () => {
    expect(edgePoint({ x: 400, y: 300, front: true }, 800, 600, EDGE)).toMatchObject({
      x: 400,
      y: 300,
      offscreen: false,
    });
    const right = edgePoint({ x: 2000, y: 305, front: true }, 800, 600, EDGE);
    expect(right.offscreen).toBe(true);
    expect(right.x).toBeCloseTo(780);
    expect(right.angle).toBeCloseTo(Math.PI / 2, 1);
    const above = edgePoint({ x: 400, y: -500, front: true }, 800, 600, EDGE);
    expect(above.y).toBeCloseTo(90);
    expect(above.angle).toBeCloseTo(0);
  });

  it('gives compass directions with north at the top of the minimap', () => {
    const camp = { x: 50, z: 50 };
    expect(compassDirection(camp, { x: 50, z: 80 })).toBe('north');
    expect(compassDirection(camp, { x: 80, z: 80 })).toBe('north-east');
    expect(compassDirection(camp, { x: 20, z: 50 })).toBe('west');
    expect(compassDirection(camp, camp)).toBeNull();
  });
});
