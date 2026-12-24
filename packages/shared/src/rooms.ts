/**
 * Online rooms for the arcade games: the messages exchanged between the web app and the room
 * server (apps/rooms), and the player codes that name the rooms.
 *
 * A player's code is also the address of their room, so one code (and one link) works for
 * every game. The server knows nothing about the rules of the games: it seats two players,
 * puts their actions in one agreed order and replays them to whoever reconnects.
 */

export const ROOM_GAMES = ['chess', 'carrom'] as const;
export type RoomGame = (typeof ROOM_GAMES)[number];

/** 0 is the player whose room it is, 1 the friend who joined. */
export type Seat = 0 | 1;

export interface RoomPlayer {
  name: string;
  /** An emoji. */
  avatar: string;
}

/** One recorded action. Entries are numbered in the order both players see them. */
export interface RoomEntry {
  n: number;
  seat: Seat;
  /** The sender's own counter, so a resent action is recorded once. */
  k: number;
  d: unknown;
}

export type ClientMessage =
  | {
      t: 'hello';
      role: 'host' | 'join';
      /** Proves this device owns the seat; never shown to the other player. */
      secret: string;
      player: RoomPlayer;
      /** Hosts say which game they are opening. */
      game?: RoomGame;
      /** The room this device was in and the next entry it needs, when reconnecting. */
      room?: string;
      have?: number;
    }
  /** Recorded and sent to both players. `reset` drops the entries before it. */
  | { t: 'act'; k: number; d: unknown; reset?: boolean }
  /** Passed straight to the other player and forgotten. */
  | { t: 'live'; d: unknown }
  | { t: 'leave' };

export type RoomPair<T> = [T, T];

export type RoomError =
  /** Someone else already uses this code. */
  | 'taken'
  /** The player with this code has no game open. */
  | 'closed'
  | 'full'
  /** A player tried to join their own room. */
  | 'self'
  | 'bad-request';

export type ServerMessage =
  | {
      t: 'welcome';
      room: string;
      game: RoomGame;
      seat: Seat;
      players: RoomPair<RoomPlayer | null>;
      here: RoomPair<boolean>;
      /** Entries this device has not seen. */
      log: RoomEntry[];
      /** Number of the next entry to be recorded. */
      next: number;
      /** Highest `k` recorded from this seat. */
      k: number;
    }
  | { t: 'room'; players: RoomPair<RoomPlayer | null>; here: RoomPair<boolean> }
  | ({ t: 'act' } & RoomEntry)
  | { t: 'live'; d: unknown }
  /** The room is gone for this device; it should not reconnect. */
  | { t: 'over'; why: 'left' | 'expired' | 'replaced' }
  | { t: 'error'; code: RoomError };

/** Answer to `GET /room/<code>`, so a friend's code leads to the right game. */
export type RoomLookup =
  { open: false } | { open: true; game: RoomGame; host: RoomPlayer; full: boolean };

export const MAX_NAME_LENGTH = 14;
/** Longest message the server accepts, in characters. */
export const MAX_MESSAGE_LENGTH = 8192;

export function isRoomGame(v: unknown): v is RoomGame {
  return ROOM_GAMES.includes(v as RoomGame);
}

/** Tidies a player's name: no control characters, single spaces, at most 14 characters. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const text = raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return [...text].slice(0, MAX_NAME_LENGTH).join('').trim();
}

// No 0/O, 1/I/L: they are easy to mix up when a code is read out loud.
const CODE_LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE = new RegExp(`^[A-Z0-9]{2,5}-[${CODE_LETTERS}]{4}$`);

/** Makes a player's code from their name, e.g. "Arun" → "ARUN-7K4Q". */
export function makeCode(name: string, random: () => number): string {
  const letters = name
    .normalize('NFD')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const start = letters.length >= 2 ? letters.slice(0, 5) : 'PLAY';
  let end = '';
  for (let i = 0; i < 4; i++) end += CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length)];
  return `${start}-${end}`;
}

/** Reads a code as people type it ("arun 7k4q", "ARUN7K4Q"); null if it can't be one. */
export function readCode(text: string): string | null {
  let code = text.toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!code.includes('-')) code = `${code.slice(0, -4)}-${code.slice(-4)}`;
  return CODE.test(code) ? code : null;
}
