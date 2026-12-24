import { useState } from 'react';
import { readCode, type RoomGame } from '@frontier/shared/rooms';
import { useProfile } from '../../online/profile';
import { findRoom, joinOnArrival, useRoom } from '../../online/roomStore';
import { useApp } from '../../state/appStore';
import { games } from '../screens/games';

/** The page a room's game is played on. */
const pageOf = (game: RoomGame) =>
  game === 'madness' ? 'carrom' : game === 'madness-chess' ? 'chess' : game;

/**
 * Finds the game a friend's code leads to and goes there, whichever game it is. `here` is the
 * game already on screen, if any.
 */
export function useJoinFriend(here?: RoomGame) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const join = async (typed: string) => {
    const code = readCode(typed);
    if (!code) {
      setProblem("That doesn't look like a code. It should look like ARUN-7K4Q.");
      return;
    }
    if (code === useProfile.getState().profile?.code) {
      setProblem("That is your own code. Type your friend's.");
      return;
    }
    setProblem(null);
    setBusy(true);
    const room = await findRoom(code);
    // Fetched while the button still says so, the game then opens at once.
    if (room.open && room.game !== here) await games[pageOf(room.game)].load().catch(() => {});
    setBusy(false);
    if (!room.open) {
      setProblem(
        'reason' in room
          ? "Can't reach the online games right now. Check your connection and try again."
          : `No game is open on ${code}. Ask your friend to open one, then try again.`,
      );
      return;
    }
    if (room.game === here) {
      useRoom.getState().join(code, room.game);
      return;
    }
    joinOnArrival(code, room.game);
    useApp.getState().goTo(pageOf(room.game));
  };

  return { join, busy, problem, clear: () => setProblem(null) };
}
