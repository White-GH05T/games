import { LogOut } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useFriend } from './Presence';

/** Makes sure a stray tap on Back doesn't end an online game for both players. */
export function LeaveGame({
  text,
  onLeave,
  onStay,
}: {
  /** What leaving means, in games for more than two. */
  text?: string;
  onLeave: () => void;
  onStay: () => void;
}) {
  const friend = useFriend();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onStay();
      }}
      aria-labelledby="leave-heading"
      className="m-auto w-[calc(100%-1.5rem)] max-w-sm rounded-3xl border border-white/20 bg-gradient-to-b from-[#1d1535] to-[#0c0818] p-6 text-center font-brand text-white shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
      data-testid="leave-online"
    >
      <LogOut className="mx-auto h-9 w-9 text-[#ffb3a8]" aria-hidden="true" />
      <h2 id="leave-heading" className="mt-3 text-xl font-extrabold">
        Leave this game?
      </h2>
      <p className="mt-1 text-sm text-white/65">
        {text ?? `The game with ${friend.name} ends for both of you.`}
      </p>
      <div className="mt-5 flex justify-center gap-3">
        <button
          type="button"
          onClick={onStay}
          className="flex-1 rounded-xl bg-gradient-to-b from-[#a78bfa] to-[#7c3aed] px-4 py-2.5 font-extrabold text-white"
          autoFocus
        >
          Keep playing
        </button>
        <button
          type="button"
          onClick={onLeave}
          className="flex-1 rounded-xl bg-white/10 px-4 py-2.5 font-bold text-white hover:bg-white/20"
        >
          Leave
        </button>
      </div>
    </dialog>
  );
}
