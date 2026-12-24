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
  const seat = useRoom((s) => s.seat);
  const here = useRoom((s) => s.here);
  const players = useRoom((s) => s.players);
  const lost = players.flatMap((p, i) => (p && i !== seat && !here[i] ? [p.name] : []));
  if (!playing || (up && lost.length === 0)) return null;
  const names = lost.length > 2 ? `${lost.length} players` : lost.join(' and ');
  const many = players.length > 2;
  return (
    <p
      className="flex items-center gap-2 rounded-full border border-[#ffb74d]/60 bg-black/80 px-4 py-1.5 text-xs font-bold text-[#ffd9a0] sm:text-sm"
      role="status"
      data-testid="online-presence"
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      {up
        ? `${names} lost connection. ${many ? 'The computer plays for them until they are back.' : 'Waiting for them to come back…'}`
        : 'You lost connection. Getting you back in…'}
    </p>
  );
}
