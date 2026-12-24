import { Cpu, Globe, Sparkles, Users } from 'lucide-react';
import type { CarromMode } from '../../arcade/carrom/CarromGame';
import { onlineAvailable } from '../../online/roomStore';

export type CarromPlay = CarromMode | 'madness';

/** The ways to play Carrom, on the classic board and in Madness. */
export function ModeToggle({
  mode,
  onPick,
}: {
  mode: CarromPlay | undefined;
  onPick: (mode: CarromPlay) => void;
}) {
  const options = [
    { id: 'cpu' as const, label: 'vs Computer', icon: Cpu },
    { id: 'local' as const, label: '2 Players', icon: Users },
    ...(onlineAvailable ? [{ id: 'online' as const, label: 'Online', icon: Globe }] : []),
    { id: 'madness' as const, label: 'Madness', icon: Sparkles },
  ];
  return (
    <div
      className="flex max-w-full flex-wrap justify-center rounded-2xl bg-black/30 p-0.5 shadow-inner sm:rounded-full"
      role="group"
      aria-label="Game mode"
      data-testid="carrom-mode"
    >
      {options.map((o) => {
        const on = o.id === mode;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => {
              if (!on) onPick(o.id);
            }}
            className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold whitespace-nowrap transition-colors sm:gap-1.5 sm:px-3 sm:text-xs ${
              on ? 'bg-[#ffd84d] text-[#5a2a00]' : 'text-white/75 hover:text-white'
            }`}
          >
            <o.icon className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
