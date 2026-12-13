declare const brand: unique symbol;

/** Nominal typing helper: a `Brand<string, 'PlayerId'>` is not assignable from a plain string. */
export type Brand<T, B extends string> = T & { readonly [brand]: B };

/** Identifies a player (account or guest). Assigned by the host, never trusted from a client. */
export type PlayerId = Brand<string, 'PlayerId'>;

export const asPlayerId = (value: string): PlayerId => value as PlayerId;

/** The player id used by offline single-player sessions. */
export const LOCAL_PLAYER_ID: PlayerId = asPlayerId('local');
