import { LoaderCircle, LogIn } from 'lucide-react';
import { useState } from 'react';
import type { RoomGame } from '@frontier/shared/rooms';
import { useJoinFriend } from './useJoinFriend';

/** Type a friend's code to join whatever game they have open. */
export function JoinForm({
  game,
  accent,
  initial = '',
}: {
  game?: RoomGame;
  accent: string;
  /** A code to start with, from a friend's link. */
  initial?: string;
}) {
  const { join, busy, problem, clear } = useJoinFriend(game);
  const [code, setCode] = useState(initial);
  return (
    <form
      className="w-full text-left"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void join(code);
      }}
    >
      <label className="mb-1 block text-xs font-bold text-white/60" htmlFor="friend-code">
        Have a friend&apos;s code?
      </label>
      <div className="flex gap-2">
        <input
          id="friend-code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            clear();
          }}
          placeholder="ARUN-7K4Q"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={16}
          enterKeyHint="go"
          className="min-w-0 flex-1 rounded-xl border-2 border-white/15 bg-black/40 px-3 py-2 text-base font-bold tracking-wider text-white outline-none placeholder:text-white/25 focus:border-white/50"
        />
        <button
          type="submit"
          disabled={busy || code.trim() === ''}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-base font-extrabold text-[#160d26] transition-opacity disabled:opacity-40"
          style={{ background: accent }}
        >
          {busy ? (
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <LogIn className="h-4 w-4" aria-hidden="true" />
          )}
          Join
        </button>
      </div>
      {problem ? (
        <p className="mt-1.5 text-xs font-bold text-[#ffb3a8]" role="alert">
          {problem}
        </p>
      ) : null}
    </form>
  );
}
