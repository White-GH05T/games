import { describe, expect, it } from 'vitest';
import {
  clampToBounds,
  damp,
  edgeScrollInput,
  groundBasis,
  ISO_BETA,
  MAX_RADIUS,
  MIN_RADIUS,
  panOffset,
  ROTATION_STEP,
  zoomRadius,
} from './cameraMath';

describe('cameraMath', () => {
  it('uses a true isometric pitch', () => {
    expect((ISO_BETA * 180) / Math.PI).toBeCloseTo(54.7356, 3);
  });

  it('produces orthonormal ground axes for any yaw', () => {
    for (const alpha of [0, 0.3, -2.2, Math.PI]) {
      const { forward, right } = groundBasis(alpha);
      expect(Math.hypot(forward.x, forward.z)).toBeCloseTo(1);
      expect(Math.hypot(right.x, right.z)).toBeCloseTo(1);
      expect(forward.x * right.x + forward.z * right.z).toBeCloseTo(0);
    }
  });

  it('moves away from the camera on "up" input', () => {
    // Camera at alpha = -π/2 sits on the -z side, so "up" must move towards +z.
    const offset = panOffset(-Math.PI / 2, 0, 1);
    expect(offset.x).toBeCloseTo(0);
    expect(offset.z).toBeCloseTo(1);
  });

  it('rotates pan directions with the camera', () => {
    const a = panOffset(0, 1, 0);
    const b = panOffset(ROTATION_STEP, 1, 0);
    expect(a.x * b.x + a.z * b.z).toBeCloseTo(0);
  });

  it('clamps to bounds', () => {
    const b = { minX: 0, maxX: 10, minZ: -5, maxZ: 5 };
    expect(clampToBounds({ x: 20, z: -9 }, b)).toEqual({ x: 10, z: -5 });
  });

  it('damps towards the target independent of frame splitting', () => {
    const once = damp(0, 10, 8, 0.1);
    const twice = damp(damp(0, 10, 8, 0.05), 10, 8, 0.05);
    expect(once).toBeCloseTo(twice);
    expect(damp(0, 10, 8, 10)).toBeCloseTo(10);
  });

  it('zooms exponentially within limits', () => {
    expect(zoomRadius(50, 100, 1)).toBeGreaterThan(50);
    expect(zoomRadius(50, -100, 1)).toBeLessThan(50);
    expect(zoomRadius(MIN_RADIUS, -10_000, 1)).toBe(MIN_RADIUS);
    expect(zoomRadius(MAX_RADIUS, 10_000, 1)).toBe(MAX_RADIUS);
  });

  it('detects edge scrolling', () => {
    expect(edgeScrollInput(2, 300, 800, 600)).toEqual({ x: -1, y: 0 });
    expect(edgeScrollInput(400, 598, 800, 600)).toEqual({ x: 0, y: -1 });
    expect(edgeScrollInput(400, 300, 800, 600)).toEqual({ x: 0, y: 0 });
  });
});
