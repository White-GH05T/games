import { Suspense } from 'react';
import { useApp } from './state/appStore';
import { FrontierMenu } from './ui/screens/FrontierMenu';
import { MainMenu } from './ui/screens/MainMenu';
import { LoadGame } from './ui/screens/LoadGame';
import { NewGame } from './ui/screens/NewGame';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { games } from './ui/screens/games';

function Loading({ label }: { label: string }) {
  return <div className="menu-backdrop grid h-full place-items-center text-ink-muted">{label}</div>;
}

export function App() {
  const screen = useApp((s) => s.screen);
  switch (screen) {
    case 'menu':
      return <MainMenu />;
    case 'frontierMenu':
      return <FrontierMenu />;
    case 'newGame':
      return <NewGame />;
    case 'loadGame':
      return <LoadGame />;
    case 'settings':
      return <SettingsScreen />;
    case 'game':
      return (
        <Suspense fallback={<Loading label="Loading game engine…" />}>
          <games.frontier.Screen />
        </Suspense>
      );
    case 'carrom':
      return (
        <Suspense fallback={<Loading label="Setting up the board…" />}>
          <games.carrom.Screen />
        </Suspense>
      );
    case 'holeIt':
      return (
        <Suspense fallback={<Loading label="Opening the void…" />}>
          <games.holeIt.Screen />
        </Suspense>
      );
    case 'sticky':
      return (
        <Suspense fallback={<Loading label="Gathering the horde…" />}>
          <games.sticky.Screen />
        </Suspense>
      );
    case 'nova':
      return (
        <Suspense fallback={<Loading label="Fuelling the starfighter…" />}>
          <games.nova.Screen />
        </Suspense>
      );
    case 'jet':
      return (
        <Suspense fallback={<Loading label="Clearing the flight deck…" />}>
          <games.jet.Screen />
        </Suspense>
      );
    case 'chess':
      return (
        <Suspense fallback={<Loading label="Setting up the pieces…" />}>
          <games.chess.Screen />
        </Suspense>
      );
    case 'pinball':
      return (
        <Suspense fallback={<Loading label="Charging the storm…" />}>
          <games.pinball.Screen />
        </Suspense>
      );
  }
}
