import { describe, expect, it } from 'vitest';
import { missionNeed, recordStage, stage, starsFor, timeBonus } from './stages';

describe('hole it stages', () => {
  it('gives later stages more time and a higher target', () => {
    expect(stage(1)).toMatchObject({ seconds: 120, target: 0.3 });
    expect(stage(2).seconds).toBeGreaterThan(stage(1).seconds);
    expect(stage(2).target).toBeGreaterThan(stage(1).target);
    expect(stage(50).seconds).toBe(240);
    expect(stage(50).target).toBe(0.8);
    expect(stage(3).seed).not.toBe(stage(4).seed);
  });

  it('awards stars past the target', () => {
    const s = stage(1);
    expect(starsFor(s, 0.29)).toBe(0);
    expect(starsFor(s, 0.3)).toBe(1);
    expect(starsFor(s, 0.46)).toBe(2);
    expect(starsFor(s, 0.61)).toBe(3);
    expect(starsFor(stage(20), 1)).toBe(3);
    // The mission must be done too.
    expect(starsFor(s, 0.61, false)).toBe(0);
  });

  it('adds time for big buildings only', () => {
    expect(timeBonus(5)).toBe(0);
    expect(timeBonus(103)).toBe(1);
    expect(timeBonus(700)).toBe(5);
  });

  it('unlocks the next stage when one is cleared and keeps the best stars', () => {
    let p = { unlocked: 1, stars: [] as number[] };
    p = recordStage(p, 1, 0);
    expect(p.unlocked).toBe(1);
    p = recordStage(p, 1, 2);
    expect(p).toEqual({ unlocked: 2, stars: [2] });
    p = recordStage(p, 1, 1);
    expect(p.stars[0]).toBe(2);
  });

  it('takes every stage to a new world, then laps with new missions', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => stage(n).theme.id)).toEqual([
      'city',
      'forest',
      'sea',
      'desert',
      'fruit',
      'farm',
      'snow',
      'candy',
      'space',
    ]);
    expect(stage(10).theme.id).toBe('city');
    expect(stage(10).mission.label).not.toBe(stage(1).mission.label);
  });

  it('asks for a share of the mission things that exist', () => {
    const objects = [
      ...Array.from({ length: 10 }, () => ({ kind: 'fish' as const })),
      { kind: 'boat' as const },
    ];
    expect(
      missionNeed({ kinds: ['fish'], label: 'fish', icon: 'fish', share: 0.5, max: 40 }, objects),
    ).toBe(5);
    expect(
      missionNeed(
        { kinds: ['ship'], label: 'ships', icon: 'sailboat', share: 0.5, max: 40 },
        objects,
      ),
    ).toBe(0);
    expect(
      missionNeed({ kinds: ['fish'], label: 'fish', icon: 'fish', share: 0.5, max: 3 }, objects),
    ).toBe(3);
  });
});
