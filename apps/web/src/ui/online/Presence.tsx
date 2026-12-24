import { WifiOff } from 'lucide-react';
import type { RoomPlayer } from '@frontier/shared/rooms';
import { avatarOf } from '../../online/profile';
import { useRoom } from '../../online/roomStore';

/** The other player in the room, with a picture that is safe to show. */
export function useFriend(): RoomPlayer {
  const friend = useRoom((s) => s.friend);
  return { name: friend?.name ?? 'Your friend', avatar: avatarOf(friend) };
}

/** Says when either side of an online game has lost its connection. */
export function Presence() {
  const playing = useRoom((s) => s.phase === 'playing');
  const up = useRoom((s) => s.up);
  const friendHere = useRoom((s) => s.here[s.seat === 0 ? 1 : 0]);
  const friend = useFriend();
  if (!playing || (up && friendHere)) return null;
  return (
    <p
      className="flex items-center gap-2 rounded-full border border-[#ffb74d]/60 bg-black/80 px-4 py-1.5 text-xs font-bold text-[#ffd9a0] sm:text-sm"
      role="status"
      data-testid="online-presence"
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      {up
        ? `${friend.name} lost connection. Waiting for them to come back…`
        : 'You lost connection. Getting you back in…'}
    </p>
  );
}
