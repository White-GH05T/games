import { cleanName, makeCode, readCode, type RoomPlayer } from '@frontier/shared/rooms';
import { create } from 'zustand';

/** Emoji a player can pick as their picture. */
export const AVATARS = [
  ...['😎', '🤩', '😈', '🤖', '👻', '👽', '🥷', '🧙'],
  ...['🦁', '🐯', '🐼', '🦊', '🐵', '🐸', '🦄', '🐲'],
  ...['🦅', '🦈', '🐙', '🦖', '🔥', '⚡', '🌟', '💎'],
  ...['👑', '🚀', '⚽', '🏏', '🎮', '🎸', '🍕', '🌶️'],
] as const;

/** A picture that is safe to show: one of ours, whatever another device sent. */
export function avatarOf(player: Pick<RoomPlayer, 'avatar'> | null | undefined): string {
  const a = player?.avatar;
  return a && (AVATARS as readonly string[]).includes(a) ? a : '🙂';
}

/** Who this device plays as online. */
export interface Profile extends RoomPlayer {
  /** What friends type to join this player's games. Kept when the name changes. */
  code: string;
  /** Proves to the room server that the code belongs to this device. Never shown. */
  secret: string;
}

const KEY = 'online.profile';
const ASKED_KEY = 'online.asked';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

function store(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Random numbers other people can't guess. */
function random(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
}

function makeSecret(): string {
  return [...crypto.getRandomValues(new Uint8Array(24))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function loadProfile(storage: Storage | null = store()): Profile | null {
  try {
    const d = JSON.parse(storage?.getItem(KEY) ?? 'null') as Partial<Profile> | null;
    if (!d) return null;
    const name = cleanName(d.name);
    const code = readCode(String(d.code));
    if (!name || !code || typeof d.secret !== 'string' || d.secret.length < 16) return null;
    return { name, avatar: avatarOf(d as RoomPlayer), code, secret: d.secret };
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    store()?.setItem(key, value);
  } catch {
    // Private mode or full storage: it lasts for this visit only.
  }
}

function wasAsked(): boolean {
  try {
    return store()?.getItem(ASKED_KEY) === '1';
  } catch {
    return false;
  }
}

interface ProfileStore {
  profile: Profile | null;
  /** Whether the home page has already asked, so it never asks twice. */
  asked: boolean;
  /** The profile form is open. */
  editing: boolean;
  edit(open: boolean): void;
  /** Saves the name and picture; the first time also makes the player's code. */
  save(name: string, avatar: string): boolean;
  /** Makes a different code, e.g. when somebody else already has this one. */
  renewCode(): void;
  skip(): void;
}

export const useProfile = create<ProfileStore>()((set, get) => ({
  profile: loadProfile(),
  asked: wasAsked(),
  editing: false,
  edit: (editing) => set({ editing }),
  save: (rawName, avatar) => {
    const name = cleanName(rawName);
    if (!name) return false;
    const old = get().profile;
    const profile: Profile = {
      name,
      avatar: avatarOf({ avatar }),
      code: old?.code ?? makeCode(name, random),
      secret: old?.secret ?? makeSecret(),
    };
    write(KEY, JSON.stringify(profile));
    write(ASKED_KEY, '1');
    set({ profile, asked: true, editing: false });
    return true;
  },
  renewCode: () => {
    const old = get().profile;
    if (!old) return;
    const profile = { ...old, code: makeCode(old.name, random) };
    write(KEY, JSON.stringify(profile));
    set({ profile });
  },
  skip: () => {
    write(ASKED_KEY, '1');
    set({ asked: true, editing: false });
  },
}));
