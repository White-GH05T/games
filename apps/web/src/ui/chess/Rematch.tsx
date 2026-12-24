import { RotateCcw } from 'lucide-react';
import { useRoom } from '../../online/roomStore';
import { useFriend } from '../online/Presence';
import { Button } from './parts';

/** Who has asked for a rematch. */
export interface Votes {
  mine: boolean;
  theirs: boolean;
}

/** Rematch for an online game: it starts once both players have asked for it. */
export function Rematch({ votes, onAgain }: { votes: Votes; onAgain: () => void }) {
  const playing = useRoom((s) => s.phase === 'playing');
  const friend = useFriend();
  return (
    <>
      <p className="w-full text-sm font-bold text-white/80" role="status">
        {!playing
          ? `${friend.name} left the game.`
          : votes.mine
            ? `Waiting for ${friend.name}…`
            : votes.theirs
              ? `${friend.name} wants a rematch!`
              : 'Colours swap in a rematch.'}
      </p>
      {playing ? (
        <Button onClick={onAgain} testId="chess-again" disabled={votes.mine} autoFocus>
          <RotateCcw className="h-5 w-5" aria-hidden="true" />
          Rematch
        </Button>
      ) : null}
    </>
  );
}
