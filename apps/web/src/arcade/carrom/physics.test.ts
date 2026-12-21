import { describe, expect, it } from 'vitest';
import { planShot } from './ai';
import {
  BOARD,
  POCKETS,
  baselineY,
  freeSpotNearCentre,
  initialDiscs,
  isMoving,
  makeDisc,
  simulateToRest,
  strikerBlocked,
} from './physics';

describe('carrom physics', () => {
  it('sets up nine coins per side, the queen and a striker without overlaps', () => {
    const discs = initialDiscs();
    expect(discs.filter((d) => d.kind === 'white')).toHaveLength(9);
    expect(discs.filter((d) => d.kind === 'black')).toHaveLength(9);
    expect(discs.filter((d) => d.kind === 'queen')).toHaveLength(1);
    for (let i = 0; i < discs.length; i++)
      for (let j = i + 1; j < discs.length; j++) {
        const a = discs[i]!;
        const b = discs[j]!;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r - 0.01);
      }
  });

  it('a disc rolled at a pocket drops in', () => {
    const disc = makeDisc(1, 'white', 200, 200);
    const pocket = POCKETS[0]!;
    const a = Math.atan2(pocket.y - disc.y, pocket.x - disc.x);
    disc.vx = Math.cos(a) * 1500;
    disc.vy = Math.sin(a) * 1500;
    const dropped = simulateToRest([disc]);
    expect(dropped).toEqual([disc]);
    expect(disc.pocketed).toBe(true);
  });

  it('friction brings every disc to rest and keeps them on the board', () => {
    const discs = initialDiscs();
    const striker = discs.find((d) => d.kind === 'striker')!;
    striker.vy = -3400;
    simulateToRest(discs);
    expect(isMoving(discs)).toBe(false);
    for (const d of discs) {
      if (d.pocketed) continue;
      expect(d.x).toBeGreaterThanOrEqual(d.r - 0.01);
      expect(d.x).toBeLessThanOrEqual(BOARD - d.r + 0.01);
      expect(d.y).toBeGreaterThanOrEqual(d.r - 0.01);
      expect(d.y).toBeLessThanOrEqual(BOARD - d.r + 0.01);
    }
  });

  it('a straight hit transfers momentum along the line of centres', () => {
    const striker = makeDisc(0, 'striker', 370, 600);
    const coin = makeDisc(1, 'white', 370, 500);
    striker.vy = -1500;
    simulateToRest([striker, coin], 0.15);
    expect(coin.vy).toBeLessThan(0);
    expect(Math.abs(coin.vx)).toBeLessThan(1);
  });

  it('finds free spots and detects blocked striker positions', () => {
    const discs = initialDiscs();
    const spot = freeSpotNearCentre(discs.filter((d) => d.kind !== 'striker'));
    expect(Math.hypot(spot.x - BOARD / 2, spot.y - BOARD / 2)).toBeGreaterThan(0);
    expect(strikerBlocked(discs, BOARD / 2, BOARD / 2)).toBe(true);
    expect(strikerBlocked(discs, BOARD / 2, baselineY('white'))).toBe(false);
  });

  it('the computer pots an easy coin', () => {
    // One black coin sitting just in front of a pocket, nothing in the way.
    const coin = makeDisc(1, 'black', 120, 600);
    const discs = [
      coin,
      makeDisc(2, 'white', 600, 300),
      makeDisc(3, 'striker', BOARD / 2, baselineY('black')),
    ];
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const shot = planShot(discs, 'black', { status: 'board' }, { white: 0, black: 0 }, random, 1);
    const striker = discs[2]!;
    striker.x = shot.x;
    striker.vx = Math.cos(shot.angle) * shot.speed;
    striker.vy = Math.sin(shot.angle) * shot.speed;
    const dropped = simulateToRest(discs);
    expect(dropped.map((d) => d.kind)).toContain('black');
  });
});
