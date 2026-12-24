import { Globe, LoaderCircle, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useProfile } from '../../online/profile';
import { useApp } from '../../state/appStore';
import { InviteButtons } from './InviteButtons';
import { JoinForm } from './JoinForm';
import { ProfileDialog } from './ProfileDialog';
import { useJoinFriend } from './useJoinFriend';

const ACCENT = '#a78bfa';

/** The player's name and picture in the page header; opens the form to change them. */
export function ProfileButton() {
  const profile = useProfile((s) => s.profile);
  const edit = useProfile((s) => s.edit);
  if (!profile) return null;
  return (
    <button
      type="button"
      onClick={() => edit(true)}
      aria-label={`Edit your profile, ${profile.name}`}
      title="Edit your name and picture"
      className="glass inline-flex max-w-44 items-center gap-2 rounded-full py-1.5 pr-3.5 pl-1.5 text-sm font-bold text-white transition-colors hover:bg-white/10"
      data-testid="profile-button"
    >
      <span
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#8b5cf6] to-[#4c1d95] text-lg"
        aria-hidden="true"
      >
        {profile.avatar}
      </span>
      <span className="truncate">{profile.name}</span>
      <Pencil className="h-3.5 w-3.5 shrink-0 text-white/50" aria-hidden="true" />
    </button>
  );
}

/** Online play on the home page: the player's own code, and a box for a friend's. */
export function HomeOnline() {
  const { profile, asked, editing, edit, skip } = useProfile();
  const invite = useApp((s) => s.invite);
  const clearInvite = useApp((s) => s.clearInvite);
  const { join, busy, problem } = useJoinFriend();
  /** The code from a friend's link, kept in the box in case their game isn't open yet. */
  const [followed, setFollowed] = useState('');

  // Opened from a friend's link: join as soon as there is a name to join with.
  useEffect(() => {
    if (!invite || !profile) return;
    setFollowed(invite);
    clearInvite();
    void join(invite);
  }, [invite, profile, clearInvite, join]);

  const asking = !profile && (invite !== null || !asked);
  return (
    <section
      className="glass mb-6 rounded-3xl p-4 sm:mb-8 sm:p-5"
      aria-labelledby="online-heading"
      data-testid="home-online"
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-8">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span
            className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#8b5cf6]/25 text-[#c4b5fd]"
            aria-hidden="true"
          >
            <Globe className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h2 id="online-heading" className="text-base font-extrabold sm:text-lg">
              Play online with friends
            </h2>
            {profile ? (
              <p className="text-sm text-white/60">
                Your code:{' '}
                <strong
                  className="font-extrabold tracking-wider whitespace-nowrap text-[#c4b5fd]"
                  data-testid="my-code"
                >
                  {profile.code}
                </strong>
              </p>
            ) : (
              <p className="text-sm text-white/60">
                Chess, Carrom and Pinball, each on your own phone.
              </p>
            )}
          </div>
        </div>
        {profile ? (
          <>
            <InviteButtons code={profile.code} />
            <div className="w-full md:w-72">
              <JoinForm key={followed} accent={ACCENT} initial={followed} />
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={() => edit(true)}
            className="rounded-xl bg-gradient-to-b from-[#a78bfa] to-[#7c3aed] px-5 py-2.5 text-sm font-extrabold text-white shadow-[0_4px_0_#4c1d95]"
          >
            Set up my profile
          </button>
        )}
      </div>
      {profile ? (
        <p className="mt-3 text-xs text-white/45">
          Open Chess, Carrom or Pinball and choose Online, then send your code or link to a friend.
          Carrom Madness has room for eight.
        </p>
      ) : null}
      {busy ? (
        <p className="mt-3 flex items-center gap-2 text-sm font-bold text-white/80" role="status">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          Finding your friend&apos;s game…
        </p>
      ) : problem ? (
        <p className="mt-3 text-sm font-bold text-[#ffb3a8]" role="alert">
          {problem}
        </p>
      ) : null}
      {editing || asking ? (
        <ProfileDialog
          invited={invite !== null}
          onClose={() => {
            clearInvite();
            skip();
          }}
        />
      ) : null}
    </section>
  );
}
