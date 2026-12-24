import { describe, expect, it } from 'vitest';
import { squareOf } from '@frontier/shared/chess';
import type { MadEvent } from '@frontier/shared/madness-chess';
import { against, tell } from './words';

const sq = squareOf('e5');
const events = {
  bribed: { t: 'bribe', by: 'w', sq, piece: -2, ok: true },
  refused: { t: 'bribe', by: 'b', sq, piece: 2, ok: false },
  bought: { t: 'buy', by: 'b', sq, piece: 2, coins: 12, ok: true },
  kept: { t: 'buy', by: 'w', sq, piece: -2, coins: 12, ok: false },
  broken: { t: 'break', by: 'b', sq },
} satisfies Record<string, MadEvent>;

describe('the news', () => {
  it('names two people by their colour', () => {
    expect(tell(events.bribed)).toBe('The black knight on e5 took the bribe and joins White!');
    expect(tell(events.refused)).toBe("The white knight on e5 refused Black's bribe.");
    expect(tell(events.kept)).toBe('Black said no. White still has a turn.');
  });

  it('speaks to one person about the computer', () => {
    const cast = against('w');
    expect(tell(events.bribed, cast)).toBe('The black knight on e5 took the bribe and joins you!');
    expect(tell(events.refused, cast)).toBe("The white knight on e5 refused the computer's bribe.");
    expect(tell(events.bought, cast)).toBe(
      'The computer bought the white knight on e5 for 12 coins.',
    );
    expect(tell(events.kept, cast)).toBe('The computer said no. You still have a turn.');
    expect(tell({ ...events.kept, by: 'b' }, cast)).toBe('You said no.');
    expect(tell(events.broken, cast)).toBe('The computer broke e5.');
  });

  it('names the friend in an online game', () => {
    const cast = against('b', 'Arun');
    expect(tell(events.bribed, cast)).toBe('The black knight on e5 took the bribe and joins Arun!');
    expect(tell({ ...events.refused, by: 'w', piece: -2 }, cast)).toBe(
      "The black knight on e5 refused Arun's bribe.",
    );
    expect(tell({ ...events.kept, by: 'b' }, cast)).toBe('Arun said no. You still have a turn.');
    expect(tell(events.kept, cast)).toBe('You said no. Arun still has a turn.');
  });
});
