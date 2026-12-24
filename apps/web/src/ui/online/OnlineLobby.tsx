import { DoorOpen, LoaderCircle, Pencil, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { ROOM_SEATS, type RoomGame } from '@frontier/shared/rooms';
import { avatarOf, useProfile } from '../../online/profile';
import { useRoom } from '../../online/roomStore';
import { InviteButtons } from './InviteButtons';
import { JoinForm } from './JoinForm';
import { ProfileForm } from './ProfileForm';

/** Inside a game: open it for a friend, or join theirs. Shown until both are at the table. */
export function OnlineLobby({
  game,
  title,
  accent,
}: {
  game: RoomGame;
  title: string;
  accent: string;
}) {
  const profile = useProfile((s) => s.profile);
  const { phase, role, up, notice, host, leave } = useRoom();
  const [editing, setEditing] = useState(false);
  const most = ROOM_SEATS[game] - 1;

  if (!profile || editing)
    return (
      <div className="flex w-full flex-col gap-3">
        {!profile ? (
          <p className="text-left text-sm text-white/70">
            Pick a name and a picture. You get your own code that friends can use to join.
          </p>
        ) : null}
        <ProfileForm
          submitLabel={profile ? 'Save' : 'Create my code'}
          {...(editing ? { cancelLabel: 'Cancel', onCancel: () => setEditing(false) } : {})}
          onSaved={() => setEditing(false)}
        />
      </div>
    );

  const note = notice ? (
    <p
      className="w-full rounded-xl bg-white/10 px-3 py-2 text-sm font-bold text-white"
      role="status"
      data-testid="online-notice"
    >
      {notice}
    </p>
  ) : null;

  if (phase === 'idle')
    return (
      <div className="flex w-full flex-col gap-4" data-testid="online-lobby">
        {note}
        <div className="flex items-center gap-3 rounded-2xl bg-black/30 p-3 text-left">
          <span className="text-3xl" aria-hidden="true">
            {avatarOf(profile)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-white">{profile.name}</p>
            <p className="text-xs text-white/60">
              Your code:{' '}
              <strong className="tracking-wider whitespace-nowrap text-white">
                {profile.code}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label="Edit your name and picture"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => host(game)}
          className="inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3 text-lg font-extrabold text-[#160d26] shadow-[0_4px_0_rgba(0,0,0,0.35)] transition-transform active:translate-y-0.5"
          style={{ background: accent }}
          data-testid="online-host"
        >
          <DoorOpen className="h-5 w-5" aria-hidden="true" />
          {most > 1 ? `Invite up to ${most} friends` : 'Invite a friend'}
        </button>
        <JoinForm game={game} accent={accent} />
      </div>
    );

  return (
    <div className="flex w-full flex-col items-center gap-4" data-testid="online-lobby">
      {note}
      {phase === 'waiting' && role === 'host' ? (
        <>
          <p className="text-sm text-white/75">
            Send this code to your {most > 1 ? 'friends' : 'friend'}:
          </p>
          <p
            className="rounded-2xl border-2 border-dashed bg-black/35 px-5 py-3 text-3xl font-extrabold tracking-widest whitespace-nowrap text-white"
            style={{ borderColor: accent }}
            data-testid="room-code"
          >
            {profile.code}
          </p>
          <InviteButtons code={profile.code} game={title} />
        </>
      ) : null}
      <p className="flex items-center gap-2 text-sm font-bold text-white" role="status">
        {up ? (
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <WifiOff className="h-4 w-4" aria-hidden="true" />
        )}
        {!up
          ? 'Connection lost. Trying again…'
          : phase === 'waiting'
            ? `Waiting for your ${most > 1 ? 'friends' : 'friend'} to join…`
            : 'Connecting…'}
      </p>
      <button
        type="button"
        onClick={leave}
        className="rounded-xl bg-white/10 px-5 py-2 text-sm font-bold text-white hover:bg-white/20"
      >
        Cancel
      </button>
    </div>
  );
}
