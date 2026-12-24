import {
  isRoomGame,
  readCode,
  type ChatLine,
  type RoomEntry,
  type RoomGame,
  type RoomLookup,
  type PerSeat,
  type RoomPlayer,
  type Seat,
} from '@frontier/shared/rooms';
import { create } from 'zustand';
import { config } from '../config';
import { useProfile } from './profile';
import { RoomClient, type RoomEnd } from './RoomClient';

/** Whether this build has a room server to talk to. */
export const onlineAvailable = config.roomsUrl !== null;

/** How a game takes part in a room. */
export interface RoomPlay {
  /** A room with no history: forget any game and wait. */
  begin(seat: Seat): void;
  /** Somebody else is at the table (called again whenever someone returns). */
  ready(): void;
  /** Who has a seat and who is connected, whenever that changes. For more than two players. */
  people?(players: PerSeat<RoomPlayer | null>, here: PerSeat<boolean>): void;
  entry(entry: RoomEntry, replay: boolean): void;
  live?(d: unknown): void;
  /** In a game the server plays itself: how it stands now. */
  state?(d: unknown): void;
  /** The friend left or the room closed. */
  end(): void;
}

interface Intent {
  role: 'host' | 'join';
  code: string;
  game: RoomGame;
}

interface RoomStore {
  /** `waiting`: the room is open and a friend can join. `playing`: there are two or more. */
  phase: 'idle' | 'connecting' | 'waiting' | 'playing';
  /** False while this device is trying to get back in. */
  up: boolean;
  role: 'host' | 'join';
  code: string;
  seat: Seat;
  players: PerSeat<RoomPlayer | null>;
  here: PerSeat<boolean>;
  /** The other player of two; still known after they leave, for the result screen. */
  friend: RoomPlayer | null;
  /** Why the last room ended or could not be joined, for the lobby to show. */
  notice: string | null;
  play: RoomPlay | null;
  /** What has been said since the first friend joined. */
  chat: ChatLine[];
  /** Our messages that are still on their way. */
  sending: string[];
  /** The friend's game this tab was last sent to, for a screen with more than one game. */
  bound: { game: RoomGame } | null;
  /** Which chat line this player has read up to (its `at`). */
  readUpTo: number;

  /** A game screen takes charge of the room, picking up a visit that was interrupted. */
  attach(game: RoomGame, play: RoomPlay): () => void;
  host(game: RoomGame): void;
  join(code: string, game: RoomGame): void;
  leave(): void;
  act(d: unknown, reset?: boolean, turn?: number): void;
  live(d: unknown): void;
  say(text: string): void;
  /** The player has seen every chat line so far. */
  readChat(): void;
  clearNotice(): void;
}

const NOTICES: Record<Exclude<RoomEnd, 'taken'>, string> = {
  closed: "Your friend hasn't opened a game yet. Ask them to open one, then try again.",
  full: 'That game is already full.',
  self: 'That is your own code. Send it to a friend, or type theirs.',
  'bad-request': 'The game could not be opened. Refresh the page and try again.',
  left: 'Your friend closed the game.',
  expired: 'The game closed because nobody was playing.',
  replaced: 'This game is now open in another tab.',
};

// A refreshed or reopened tab goes back to its game; a new visit does not.
const INTENT_KEY = 'online.room';

function readIntent(): Intent | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(INTENT_KEY) ?? 'null') as Partial<Intent> | null;
    const code = readCode(String(d?.code));
    if (!d || !code || !isRoomGame(d.game) || (d.role !== 'host' && d.role !== 'join')) return null;
    return { role: d.role, code, game: d.game };
  } catch {
    return null;
  }
}

function writeIntent(intent: Intent | null) {
  try {
    if (intent) sessionStorage.setItem(INTENT_KEY, JSON.stringify(intent));
    else sessionStorage.removeItem(INTENT_KEY);
  } catch {
    // Storage unavailable: a refresh just won't return to the game.
  }
}

// So a refreshed page doesn't announce old messages again, but does announce missed ones.
const READ_KEY = 'online.chat.read';

function loadReadUpTo(): number {
  try {
    return Number(sessionStorage.getItem(READ_KEY)) || 0;
  } catch {
    return 0;
  }
}

const EMPTY = {
  phase: 'idle' as const,
  up: true,
  seat: 0 as Seat,
  players: [null, null] as PerSeat<RoomPlayer | null>,
  here: [false, false] as PerSeat<boolean>,
  chat: [] as ChatLine[],
  sending: [] as string[],
};

let client: RoomClient | null = null;

/** The one online room this tab can be in. */
export const useRoom = create<RoomStore>()((set, get) => {
  const drop = (notice: string | null) => {
    client = null;
    writeIntent(null);
    const wasPlaying = get().phase === 'playing';
    set({ ...EMPTY, notice });
    if (wasPlaying) get().play?.end();
  };

  /** Joins or opens a room, dropping any earlier one. */
  const start = (intent: Intent) => {
    const { profile } = useProfile.getState();
    if (!profile || config.roomsUrl === null) return;
    client?.stop();
    writeIntent(intent);
    set({
      ...EMPTY,
      phase: 'connecting',
      role: intent.role,
      code: intent.code,
      notice: null,
      friend: null,
    });
    const mine = new RoomClient({
      url: `${config.roomsUrl}/room/${intent.code}`,
      role: intent.role,
      ...(intent.role === 'host' ? { game: intent.game } : {}),
      secret: profile.secret,
      player: { name: profile.name, avatar: profile.avatar },
      events: {
        seated: (seat, game, fresh) => {
          if (game !== intent.game) {
            // The host opened something else since this friend looked.
            mine.leave();
            drop('Your friend switched to another game. Enter their code again.');
            return;
          }
          set({ seat });
          if (fresh) get().play?.begin(seat);
        },
        entry: (entry, replay) => get().play?.entry(entry, replay),
        room: (players, here) => {
          const was = get().phase;
          const playing = players.filter((p) => p !== null).length > 1;
          set({ players, here, phase: playing ? 'playing' : 'waiting' });
          const friend = players[get().seat === 0 ? 1 : 0];
          if (friend) set({ friend, notice: null });
          get().play?.people?.(players, here);
          if (playing) get().play?.ready();
          else if (was === 'playing') {
            const many = players.length > 2;
            set({ notice: many ? 'Everyone else has left.' : 'Your friend left the game.' });
            get().play?.end();
          }
        },
        live: (d) => get().play?.live?.(d),
        state: (d) => get().play?.state?.(d),
        chat: (chat, sending) => set({ chat, sending }),
        link: (up) => set({ up }),
        end: (why) => {
          if (why === 'taken') {
            // Somebody else has this code already (very rare): make another and carry on.
            useProfile.getState().renewCode();
            const { profile: renewed } = useProfile.getState();
            if (renewed) start({ ...intent, code: renewed.code });
            return;
          }
          drop(NOTICES[why]);
        },
      },
    });
    client = mine;
  };

  return {
    ...EMPTY,
    role: 'host',
    code: '',
    friend: null,
    notice: null,
    play: null,
    bound: null,
    readUpTo: loadReadUpTo(),
    attach: (game, play) => {
      set({ play, notice: null });
      const intent = readIntent();
      let starting: ReturnType<typeof setTimeout> | undefined;
      // A moment later, because React's development mode opens every screen twice.
      if (intent?.game === game) starting = setTimeout(() => start(intent));
      else writeIntent(null);
      return () => {
        clearTimeout(starting);
        // Moving to another page of the site leaves the game.
        if (get().play !== play || (starting && !client)) return;
        client?.leave();
        client = null;
        // Unless it is to join a friend in another one.
        if (readIntent()?.game === game) writeIntent(null);
        set({ ...EMPTY, notice: null, play: null });
      };
    },
    host: (game) => {
      const { profile } = useProfile.getState();
      if (profile) start({ role: 'host', code: profile.code, game });
    },
    join: (code, game) => start({ role: 'join', code, game }),
    leave: () => {
      client?.leave();
      drop(null);
    },
    act: (d, reset, turn) => client?.act(d, reset, turn),
    live: (d) => client?.live(d),
    say: (text) => client?.say(text),
    readChat: () => {
      const readUpTo = get().chat.at(-1)?.at ?? 0;
      if (readUpTo <= get().readUpTo) return;
      set({ readUpTo });
      try {
        sessionStorage.setItem(READ_KEY, String(readUpTo));
      } catch {
        // Storage unavailable: a refresh may announce old messages again.
      }
    },
    clearNotice: () => set({ notice: null }),
  };
});

/** Whether a game screen should open straight into its online room. */
export const headedForRoom = (game: RoomGame) => readIntent()?.game === game;

/** Asks to be let into a friend's game as soon as that game's screen opens. */
export function joinOnArrival(code: string, game: RoomGame) {
  writeIntent({ role: 'join', code, game });
  useRoom.setState({ bound: { game } });
}

export type FriendRoom = RoomLookup | { open: false; reason: 'offline' };

/** Looks up which game a friend has open. */
export async function findRoom(code: string): Promise<FriendRoom> {
  try {
    if (config.roomsUrl === null) throw new Error('No room server');
    const res = await fetch(`${config.roomsUrl.replace(/^ws/, 'http')}/room/${code}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Room server answered ${res.status}`);
    const d = (await res.json()) as RoomLookup;
    return d.open && isRoomGame(d.game) ? d : { open: false };
  } catch {
    return { open: false, reason: 'offline' };
  }
}

/** The address a friend can open to join this player's game. */
export function inviteLink(code: string): string {
  return `${location.origin}${location.pathname}#/join/${code}`;
}
