import {
  Angry,
  Coins,
  Flame,
  Gift,
  Hammer,
  HandCoins,
  Handshake,
  Swords,
  type LucideIcon,
} from 'lucide-react';
import {
  BREAK_COST,
  COINS,
  MAX_BREAKS,
  PATIENCE,
  type RageState,
  type Tool,
} from '@frontier/shared/madness-chess';

export const TOOLS: Record<Tool, { label: string; icon: LucideIcon }> = {
  bribe: { label: 'Bribe', icon: HandCoins },
  offer: { label: 'Buy', icon: Handshake },
  donate: { label: 'Donate', icon: Gift },
  break: { label: 'Break', icon: Hammer },
};

export const RAGE_LABEL: Record<RageState, string> = {
  locked: 'Rage locked',
  ready: 'Rage ready',
  used: 'Rage used',
};

const RULES: { icon: LucideIcon; name: string; text: string }[] = [
  {
    icon: Coins,
    name: 'Coins',
    text: `Split ${COINS} coins between your pieces. That is each piece's worth. What you keep is your storage.`,
  },
  {
    icon: Angry,
    name: 'Frustration',
    text: `Each move uses up ${PATIENCE} coins of a piece's patience. Once that is more than its worth, it is frustrated.`,
  },
  {
    icon: HandCoins,
    name: 'Bribe',
    text: 'Pay a frustrated enemy piece at least its worth and it joins you. One of your pieces must be able to reach it. If it refuses, the coins and your turn are gone.',
  },
  {
    icon: Handshake,
    name: 'Buy',
    text: 'Offer coins for an enemy piece, once per turn. A yes gives you the piece and ends your turn. After a no you play on.',
  },
  {
    icon: Gift,
    name: 'Donate',
    text: 'Give one of your pieces more coins, once per turn. You still have your turn.',
  },
  {
    icon: Flame,
    name: 'Rage',
    text: "Once per game, after losing a piece that isn't a pawn: two moves in one turn. The first can't give check.",
  },
  {
    icon: Hammer,
    name: 'Break',
    text: `Pay ${BREAK_COST} coins to destroy an empty square that one of your pieces can reach, up to ${MAX_BREAKS} per game and not next to a king. Only knights get across. It ends your turn.`,
  },
  {
    icon: Swords,
    name: 'Winning',
    text: 'Captured pieces pay their worth into your storage. In check, only a chess move helps. Checkmate wins.',
  },
];

export function MadnessRules() {
  return (
    <ul className="grid w-full gap-2 text-left">
      {RULES.map((r) => (
        <li key={r.name} className="flex gap-2.5 text-xs leading-snug text-white/75">
          <r.icon className="mt-0.5 h-4 w-4 shrink-0 text-[#e8b84a]" aria-hidden="true" />
          <span>
            <b className="text-white">{r.name}.</b> {r.text}
          </span>
        </li>
      ))}
    </ul>
  );
}
