import type { DifficultyId, WorldSizeId } from '@frontier/game-data';
import { readCode } from '@frontier/shared/rooms';
import { create } from 'zustand';

export type Screen =
  | 'menu'
  | 'frontierMenu'
  | 'newGame'
  | 'loadGame'
  | 'settings'
  | 'game'
  | 'carrom'
  | 'holeIt'
  | 'sticky'
  | 'nova'
  | 'chess'
  | 'pinball'
  | 'jet';
export type HostKind = 'local' | 'server';

export interface GameLaunchConfig {
  seed: string;
  difficulty: DifficultyId;
  worldSize: WorldSizeId;
  host: HostKind;
  /** Save slot this game writes to (single-player only). */
  saveId: string;
  /** Resume the save in `saveId` instead of starting a new world. */
  resume?: boolean;
}

interface AppStore {
  screen: Screen;
  /** Set when the player starts a game; the game screen reads it to boot. */
  launch: GameLaunchConfig | null;
  /** The code in a friend's `#/join/<code>` link that brought the player here. */
  invite: string | null;
  clearInvite(): void;
  goTo(screen: Exclude<Screen, 'game'>): void;
  startGame(config: GameLaunchConfig): void;
  exitToMenu(): void;
}

/**
 * Every screen has its own address (`#/carrom`, `#/hole-it`, …), so each game opens as its
 * own page: the browser's Back button returns to the games list instead of leaving the site,
 * and a game's link can be shared or refreshed. Hash addresses need no server set-up.
 */
export const SCREEN_PATHS: Record<Screen, string> = {
  menu: '',
  frontierMenu: 'frontier-menu',
  newGame: 'new-game',
  loadGame: 'load-game',
  settings: 'settings',
  game: 'frontier',
  carrom: 'carrom',
  holeIt: 'hole-it',
  sticky: 'sticky-fight',
  nova: 'nova-strike',
  chess: 'chess-3d',
  pinball: 'pinball',
  jet: 'jet-ace',
};

export function inviteFromHash(hash: string): string | null {
  const code = /^#\/join\/([^/?]{1,40})/.exec(hash)?.[1];
  return code ? readCode(code) : null;
}

export function screenFromHash(hash: string): Screen {
  const path = hash.replace(/^#\/?/, '').replace(/\/$/, '');
  const found = (Object.keys(SCREEN_PATHS) as Screen[]).find((s) => SCREEN_PATHS[s] === path);
  return found ?? 'menu';
}

const hasWindow = typeof window !== 'undefined' && typeof history !== 'undefined';

function urlFor(screen: Screen) {
  const path = SCREEN_PATHS[screen];
  return path ? `#/${path}` : `${location.pathname}${location.search}`;
}

interface NavState {
  /** Position of this entry in the history we created. */
  depth: number;
  /** Position of the latest games-list entry before this one, or -1 if there is none. */
  menuAt: number;
}

function navState(): NavState {
  const s = history.state as Partial<NavState> | null;
  return { depth: s?.depth ?? 0, menuAt: s?.menuAt ?? -1 };
}

/** Records a move to `screen` in the browser history. */
function navigate(screen: Screen) {
  if (!hasWindow) return;
  if (screenFromHash(location.hash) === screen) return;
  const { depth, menuAt } = navState();
  if (screen === 'menu') {
    // Return to the games list entry we already have, so Back doesn't bounce into a game.
    if (menuAt >= 0 && menuAt < depth) {
      history.go(menuAt - depth);
      return;
    }
    history.pushState(
      { depth: depth + 1, menuAt: depth + 1 } satisfies NavState,
      '',
      urlFor(screen),
    );
    return;
  }
  history.pushState({ depth: depth + 1, menuAt } satisfies NavState, '', urlFor(screen));
}

function initialScreen(): Screen {
  if (!hasWindow) return 'menu';
  let screen = screenFromHash(location.hash);
  // A Frontier world can't be resumed from the address alone; start at its New game page.
  if (screen === 'game') screen = 'newGame';
  const state: NavState = { depth: 0, menuAt: screen === 'menu' ? 0 : -1 };
  history.replaceState(state, '', urlFor(screen));
  return screen;
}

// Read before `initialScreen` tidies the address.
const invited = hasWindow ? inviteFromHash(location.hash) : null;

export const useApp = create<AppStore>()((set) => ({
  screen: initialScreen(),
  launch: null,
  invite: invited,
  clearInvite: () => set({ invite: null }),
  goTo: (screen) => {
    set({ screen });
    navigate(screen);
  },
  startGame: (launch) => {
    set({ screen: 'game', launch });
    navigate('game');
  },
  exitToMenu: () => {
    set({ screen: 'frontierMenu', launch: null });
    navigate('frontierMenu');
  },
}));

if (hasWindow) {
  // Back / Forward buttons: show whichever page the address now names.
  window.addEventListener('popstate', () => {
    const invite = inviteFromHash(location.hash);
    if (invite) {
      // A friend's link opened in a tab that was already here.
      const { depth } = navState();
      history.replaceState({ depth, menuAt: depth } satisfies NavState, '', urlFor('menu'));
      useApp.setState({ screen: 'menu', launch: null, invite });
      return;
    }
    const screen = screenFromHash(location.hash);
    const { launch } = useApp.getState();
    if (screen === 'game' && !launch) useApp.setState({ screen: 'frontierMenu' });
    else useApp.setState({ screen, launch: screen === 'game' ? launch : null });
  });
}
