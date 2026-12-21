import { describe, expect, it } from 'vitest';
import { SPECS, type ObjectKind } from './kinds';
import { PARTS } from './parts';
import { missionNeed, stage } from './stages';
import { THEMES } from './themes';
import { CELL, ROAD, WORLD, generateWorld } from './world';

describe('hole it worlds', () => {
  it('has a 3D model for every kind of thing', () => {
    for (const kind of Object.keys(SPECS) as ObjectKind[]) {
      expect(PARTS[kind], kind).toBeDefined();
      expect(PARTS[kind].length, kind).toBeGreaterThan(0);
    }
  });

  for (const theme of THEMES) {
    describe(theme.name, () => {
      const world = generateWorld(theme.id, 4242);

      it('is deterministic and full of things of every size', () => {
        expect(generateWorld(theme.id, 4242).objects).toEqual(world.objects);
        expect(world.theme).toBe(theme.id);
        expect(world.objects.length).toBeGreaterThan(600);
        expect(world.objects.length).toBeLessThan(4000);
        const radii = world.objects.map((o) => o.r);
        expect(Math.min(...radii)).toBeLessThan(10);
        expect(Math.max(...radii)).toBeGreaterThan(60);
        // Something moves: wanderers and lane traffic.
        expect(world.objects.some((o) => o.wander)).toBe(true);
        expect(world.objects.some((o) => !o.wander && (o.vx || o.vy))).toBe(true);
        for (const o of world.objects) {
          expect(o.x).toBeGreaterThan(-1);
          expect(o.x).toBeLessThan(WORLD + 1);
          expect(o.y).toBeGreaterThan(-1);
          expect(o.y).toBeLessThan(WORLD + 1);
        }
      });

      it('starts the hole in a clear spot', () => {
        const { x, y } = world.startPoint;
        for (const o of world.objects)
          if (o.r >= 20) expect(Math.hypot(o.x - x, o.y - y)).toBeGreaterThan(o.r + 49);
      });

      it('keeps wandering creatures inside the blocks', () => {
        for (const o of world.objects.filter((o) => o.wander)) {
          expect(o.x % CELL).toBeGreaterThan(ROAD);
          expect(o.y % CELL).toBeGreaterThan(ROAD);
        }
      });

      it('has enough of each mission to finish it', () => {
        for (const mission of theme.missions)
          expect(missionNeed(mission, world.objects), mission.label).toBeGreaterThanOrEqual(5);
      });
    });
  }

  it('builds each stage in its own world', () => {
    const a = generateWorld(stage(2).theme.id, stage(2).seed);
    const b = generateWorld(stage(3).theme.id, stage(3).seed);
    expect(a.theme).toBe('forest');
    expect(b.theme).toBe('sea');
  });
});
