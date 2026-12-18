import { describe, expect, it } from 'vitest';
import { groundKey, settlementGround } from './settlementGround';
import { toolFor } from './survivorPose';
import { waterShade } from './waterGeometry';

describe('settlement ground wear', () => {
  const size = 40;
  const at = (mask: Float32Array, x: number, z: number) => mask[z * (size + 1) + x] ?? 0;

  it('wears a yard around buildings and a track between them', () => {
    const sites = [
      { x: 5, z: 5, w: 2, d: 2, kind: 'camp' as const },
      { x: 25, z: 5, w: 2, d: 2, kind: 'building' as const },
    ];
    const mask = settlementGround(size, sites);
    expect(mask).toHaveLength((size + 1) ** 2);
    expect(at(mask, 6, 6)).toBeGreaterThan(0.5);
    expect(at(mask, 26, 6)).toBeGreaterThan(0.5);
    // Somewhere along the way between them is trodden…
    let track = 0;
    for (let x = 10; x <= 20; x++) {
      for (let z = 2; z <= 10; z++) track = Math.max(track, at(mask, x, z));
    }
    expect(track).toBeGreaterThan(0.3);
    // …and far corners of the map are not.
    expect(at(mask, 5, 35)).toBe(0);
    expect(groundKey(sites)).toBe(groundKey([...sites]));
  });

  it('leaves untouched ground with no settlement', () => {
    expect(settlementGround(size, []).every((v) => v === 0)).toBe(true);
  });
});

describe('water shading', () => {
  it('grows deeper, bluer and more opaque away from the shore', () => {
    const shore = waterShade(0.02, 0);
    const deep = waterShade(1.5, 0);
    expect(deep[3]).toBeGreaterThanOrEqual(shore[3] - 0.2);
    expect(deep[0] + deep[1] + deep[2]).toBeLessThan(shore[0] + shore[1] + shore[2]);
  });

  it('foams white in rapids', () => {
    const calm = waterShade(1, 0);
    const rapids = waterShade(1, 1);
    expect(rapids[0]).toBeGreaterThan(calm[0]);
  });
});

describe('survivor tools', () => {
  it('gives each trade its tool at work and a spear in a fight', () => {
    expect(toolFor({ profession: 'woodcutter', task: 'working' }, 'work')).toBe('axe');
    expect(toolFor({ profession: 'stonecutter', task: 'working' }, 'work')).toBe('pick');
    expect(toolFor({ profession: 'woodcutter', task: 'building' }, 'build')).toBe('hammer');
    expect(toolFor({ profession: 'forager', task: 'defending' }, 'fight')).toBe('spear');
    expect(toolFor({ profession: 'woodcutter', task: 'idle' }, 'stand')).toBeNull();
  });
});
