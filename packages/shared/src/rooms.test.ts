import { describe, expect, it } from 'vitest';
import {
  cleanChat,
  cleanName,
  isRoomGame,
  makeCode,
  MAX_CHAT_LENGTH,
  MAX_NAME_LENGTH,
  readCode,
  ROOM_GAMES,
} from './rooms.js';

describe('player codes', () => {
  const rolls = (values: number[]) => () => values.shift() ?? 0;

  it('starts with the name and ends with four easy-to-read characters', () => {
    expect(makeCode('Arun', rolls([0, 0.5, 0.99, 0.2]))).toMatch(/^ARUN-[2-9A-Z]{4}$/);
    expect(makeCode('José María', rolls([]))).toBe('JOSEM-2222');
  });

  it('works for names without Latin letters', () => {
    expect(makeCode('அருண்', rolls([]))).toBe('PLAY-2222');
    expect(makeCode('X', rolls([]))).toBe('PLAY-2222');
  });

  it('every code it makes can be read back', () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const name of ['Arun', 'Bo', 'Player One', '7up', '🙂'])
      for (let i = 0; i < 200; i++) {
        const code = makeCode(name, random);
        expect(readCode(code)).toBe(code);
        expect(code).not.toMatch(/-.*[01OIL]/);
      }
  });

  it('reads codes the way people type them', () => {
    expect(readCode(' arun 7k4q ')).toBe('ARUN-7K4Q');
    expect(readCode('ARUN7K4Q')).toBe('ARUN-7K4Q');
    expect(readCode('arun-7k4q')).toBe('ARUN-7K4Q');
  });

  it('turns down text that is not a code', () => {
    for (const text of ['', 'ARUN', '7K4Q', 'ARUN-7K4', 'ARUNACHALAM-7K4Q', 'ARUN-7K4O', '../x'])
      expect(readCode(text)).toBeNull();
  });
});

describe('names', () => {
  it('tidies spaces and hidden characters and keeps names short', () => {
    expect(cleanName('  Arun   K ')).toBe('Arun K');
    expect(cleanName('A\u202Erun\u0007')).toBe('Arun');
    expect([...cleanName('x'.repeat(50))]).toHaveLength(MAX_NAME_LENGTH);
    expect(cleanName(42)).toBe('');
    expect(cleanName('அருண்')).toBe('அருண்');
  });
});

describe('chat messages', () => {
  it('become one tidy line of limited length', () => {
    expect(cleanChat('  Good\n\n move! ')).toBe('Good move!');
    expect(cleanChat('abc\u202Edef\u0007')).toBe('abcdef');
    expect([...cleanChat('😀'.repeat(300))]).toHaveLength(MAX_CHAT_LENGTH);
    expect(cleanChat({ text: 'hi' })).toBe('');
  });

  it('keep scripts and emoji that are written with joiners', () => {
    for (const text of ['நல்ல ஆட்டம்!', 'ക്\u200D', '👨\u200D👩\u200D👧'])
      expect(cleanChat(text)).toBe(text);
  });

  it('are nothing when there is nothing to see', () => {
    expect(cleanChat(' \n ')).toBe('');
    expect(cleanChat('\u200D\u200D')).toBe('');
  });
});

it('knows which games have rooms', () => {
  for (const game of ROOM_GAMES) expect(isRoomGame(game)).toBe(true);
  expect(isRoomGame('pinball')).toBe(true);
  expect(isRoomGame('frontier')).toBe(false);
  expect(isRoomGame(undefined)).toBe(false);
});
