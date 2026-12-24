import { describe, expect, it } from 'vitest';
import { LEVEL_INFO } from './ai';
import { countResult, emptySave, loadSave, pickSide, writeSave } from './meta';

/** Enough of localStorage for a save. */
function shelf(text?: string) {
  let kept = text ?? null;
  return {
    getItem: () => kept,
    setItem: (_: string, value: string) => {
      kept = value;
    },
  };
}

describe('what chess remembers', () => {
  it('opens saves from before Madness could be played against the computer', () => {
    const old = {
      opponent: 'local',
      level: 'hell',
      side: 'b',
      rotate: false,
      crowns: 70,
      record: { hell: { won: 2, lost: 5, drawn: 1 } },
    };
    const save = loadSave(shelf(JSON.stringify(old)));
    expect(save).toMatchObject({ opponent: 'local', level: 'hell', side: 'b', crowns: 70 });
    expect(save.record.hell).toEqual({ won: 2, lost: 5, drawn: 1 });
    expect(save.madOpponent).toBe('cpu');
    expect(save.madRecord.hell).toEqual({ won: 0, lost: 0, drawn: 0 });
  });

  it('starts over when a save makes no sense', () => {
    for (const junk of ['{', 'null', '{"level":"x","crowns":"many","madRecord":3}'])
      expect(loadSave(shelf(junk))).toEqual(emptySave());
  });

  it('keeps the two kinds of chess apart but shares the crowns', () => {
    const { prize } = LEVEL_INFO.difficult;
    const save = emptySave();
    expect(countResult(save, 'madRecord', 'difficult', 'won')).toBe(prize);
    expect(countResult(save, 'record', 'difficult', 'drawn')).toBe(Math.floor(prize / 3));
    expect(countResult(save, 'madRecord', 'difficult', 'lost')).toBe(0);
    expect(save.madRecord.difficult).toEqual({ won: 1, lost: 1, drawn: 0 });
    expect(save.record.difficult).toEqual({ won: 0, lost: 0, drawn: 1 });
    expect(save.crowns).toBe(prize + Math.floor(prize / 3));
    const disk = shelf();
    writeSave({ ...save, madOpponent: 'local' }, disk);
    expect(loadSave(disk)).toEqual({ ...save, madOpponent: 'local' });
    writeSave({ ...save, madOpponent: 'online' }, disk);
    expect(loadSave(disk).madOpponent).toBe('online');
  });

  it('gives the colour that was picked, and either one for random', () => {
    expect([pickSide('w'), pickSide('b')]).toEqual(['w', 'b']);
    expect([pickSide('random', () => 0.2), pickSide('random', () => 0.8)]).toEqual(['w', 'b']);
  });
});
