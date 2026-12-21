import { describe, expect, it } from 'vitest';
import { resolveShot, sidePoints, type QueenState } from './rules';

const board: QueenState = { status: 'board' };
const none = { white: 0, black: 0 };

describe('carrom rules', () => {
  it('keeps the turn after pocketing an own coin', () => {
    const r = resolveShot({
      shooter: 'white',
      pocketed: ['white'],
      strikerPocketed: false,
      queen: board,
      offBefore: none,
    });
    expect(r.nextShooter).toBe('white');
    expect(r.foul).toBe(false);
    expect(r.restore).toEqual([]);
  });

  it('passes the turn after a miss or an opponent coin', () => {
    expect(
      resolveShot({
        shooter: 'white',
        pocketed: [],
        strikerPocketed: false,
        queen: board,
        offBefore: none,
      }).nextShooter,
    ).toBe('black');
    expect(
      resolveShot({
        shooter: 'white',
        pocketed: ['black'],
        strikerPocketed: false,
        queen: board,
        offBefore: none,
      }).nextShooter,
    ).toBe('black');
  });

  it('pocketing the striker returns this shot’s coins plus a penalty coin', () => {
    const r = resolveShot({
      shooter: 'black',
      pocketed: ['black'],
      strikerPocketed: true,
      queen: board,
      offBefore: { white: 0, black: 2 },
    });
    expect(r.foul).toBe(true);
    expect(r.nextShooter).toBe('white');
    expect(r.restore).toEqual(['black', 'black']);
  });

  it('no penalty coin when nothing has been pocketed yet', () => {
    const r = resolveShot({
      shooter: 'white',
      pocketed: [],
      strikerPocketed: true,
      queen: board,
      offBefore: none,
    });
    expect(r.restore).toEqual([]);
  });

  it('the queen must be covered on the following shot', () => {
    const pocketed = resolveShot({
      shooter: 'white',
      pocketed: ['queen'],
      strikerPocketed: false,
      queen: board,
      offBefore: none,
    });
    expect(pocketed.queen).toEqual({ status: 'pending', by: 'white' });
    expect(pocketed.nextShooter).toBe('white');

    const covered = resolveShot({
      shooter: 'white',
      pocketed: ['white'],
      strikerPocketed: false,
      queen: pocketed.queen,
      offBefore: none,
    });
    expect(covered.queen).toEqual({ status: 'covered', by: 'white' });

    const missed = resolveShot({
      shooter: 'white',
      pocketed: [],
      strikerPocketed: false,
      queen: pocketed.queen,
      offBefore: none,
    });
    expect(missed.queen).toEqual({ status: 'board' });
    expect(missed.restore).toEqual(['queen']);
    expect(missed.nextShooter).toBe('black');
  });

  it('queen and an own coin in one shot covers her at once', () => {
    const r = resolveShot({
      shooter: 'black',
      pocketed: ['queen', 'black'],
      strikerPocketed: false,
      queen: board,
      offBefore: none,
    });
    expect(r.queen).toEqual({ status: 'covered', by: 'black' });
  });

  it('scores coins plus the covered queen', () => {
    expect(sidePoints(4, { status: 'covered', by: 'white' }, 'white')).toBe(7);
    expect(sidePoints(4, { status: 'covered', by: 'white' }, 'black')).toBe(4);
  });
});
