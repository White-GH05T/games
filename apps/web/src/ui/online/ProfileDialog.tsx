import { useEffect, useRef } from 'react';
import { useProfile } from '../../online/profile';
import { ProfileForm } from './ProfileForm';

/**
 * Asks for a name and picture. The home page shows it once by itself; after that it opens
 * only from the profile button.
 */
export function ProfileDialog({ invited, onClose }: { invited: boolean; onClose: () => void }) {
  const profile = useProfile((s) => s.profile);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    // `showModal` keeps the keyboard inside and closes on Escape.
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="profile-heading"
      className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md overflow-y-auto rounded-3xl border border-[#8b5cf6]/40 bg-gradient-to-b from-[#1d1535] to-[#0c0818] p-5 font-brand text-white shadow-[0_0_80px_rgba(139,92,246,0.35)] backdrop:bg-black/75 backdrop:backdrop-blur-sm sm:p-7"
      data-testid="profile-dialog"
    >
      <h2 id="profile-heading" className="text-2xl font-extrabold tracking-tight">
        {profile
          ? 'Edit your profile'
          : invited
            ? 'Your friend invited you to play!'
            : 'Want to play online with friends?'}
      </h2>
      <p className="mt-1 mb-5 text-sm leading-relaxed text-white/65">
        {profile
          ? 'Your friends see this when you play together. Your code stays the same.'
          : invited
            ? 'Pick a name and a picture, and we will take you to their game.'
            : 'Pick a name and a picture. You get your own code that friends can use to join your games.'}
      </p>
      <ProfileForm
        submitLabel={profile ? 'Save' : invited ? 'Join the game' : 'Create my code'}
        cancelLabel={profile ? 'Cancel' : 'Not now'}
        onCancel={onClose}
        onSaved={() => ref.current?.close()}
      />
    </dialog>
  );
}
