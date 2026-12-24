import { useState } from 'react';
import { cleanName, MAX_NAME_LENGTH } from '@frontier/shared/rooms';
import { AVATARS, useProfile } from '../../online/profile';

/** Name and picture: all it takes to play online. */
export function ProfileForm({
  submitLabel,
  cancelLabel,
  onCancel,
  onSaved,
}: {
  submitLabel: string;
  cancelLabel?: string;
  onCancel?: () => void;
  onSaved?: () => void;
}) {
  const profile = useProfile((s) => s.profile);
  const save = useProfile((s) => s.save);
  const [name, setName] = useState(profile?.name ?? '');
  const [avatar, setAvatar] = useState<string>(
    () => profile?.avatar ?? AVATARS[Math.floor(Math.random() * AVATARS.length)]!,
  );
  const [missing, setMissing] = useState(false);

  return (
    <form
      className="flex w-full flex-col gap-4 text-left"
      onSubmit={(e) => {
        e.preventDefault();
        if (save(name, avatar)) onSaved?.();
        else setMissing(true);
      }}
      data-testid="profile-form"
    >
      <div className="flex items-center gap-3">
        <span
          className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#8b5cf6] to-[#4c1d95] text-4xl shadow-[0_0_24px_rgba(139,92,246,0.55)]"
          aria-hidden="true"
        >
          {avatar}
        </span>
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-xs font-bold text-white/60">Your name</span>
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setMissing(false);
            }}
            onBlur={() => setName((n) => cleanName(n))}
            maxLength={MAX_NAME_LENGTH * 2}
            placeholder="e.g. Arun"
            autoComplete="nickname"
            enterKeyHint="done"
            aria-invalid={missing}
            // At least 16px, or iPhones zoom the page in.
            className="w-full rounded-xl border-2 border-white/15 bg-black/40 px-3 py-2.5 text-base font-bold text-white outline-none placeholder:text-white/30 focus:border-[#a78bfa]"
          />
        </label>
      </div>
      {missing ? (
        <p className="-mt-2 text-xs font-bold text-[#ff8f8f]" role="alert">
          Type a name first.
        </p>
      ) : null}
      <fieldset>
        <legend className="mb-1.5 text-xs font-bold text-white/60">Your picture</legend>
        <div className="grid grid-cols-8 gap-1.5">
          {AVATARS.map((a) => {
            const on = a === avatar;
            return (
              <button
                key={a}
                type="button"
                onClick={() => setAvatar(a)}
                aria-pressed={on}
                aria-label={`Picture ${a}`}
                className={`grid aspect-square place-items-center rounded-xl border-2 text-xl transition-colors sm:text-2xl ${
                  on
                    ? 'border-[#a78bfa] bg-[#8b5cf6]/35'
                    : 'border-transparent bg-white/5 hover:bg-white/15'
                }`}
              >
                {a}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="flex-1 rounded-xl bg-gradient-to-b from-[#a78bfa] to-[#7c3aed] px-5 py-3 text-base font-extrabold whitespace-nowrap text-white shadow-[0_4px_0_#4c1d95]"
        >
          {submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl bg-white/10 px-5 py-3 text-base font-bold text-white/85 hover:bg-white/15"
          >
            {cancelLabel}
          </button>
        ) : null}
      </div>
    </form>
  );
}
