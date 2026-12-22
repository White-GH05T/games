import { lazy, Suspense } from 'react';
import { useApp } from './state/appStore';
import { FrontierMenu } from './ui/screens/FrontierMenu';
import { MainMenu } from './ui/screens/MainMenu';
import { LoadGame } from './ui/screens/LoadGame';
import { NewGame } from './ui/screens/NewGame';
import { SettingsScreen } from './ui/screens/SettingsScreen';

// The 3D game (Babylon.js) is code-split so menus load instantly.
const GameScreen = lazy(() => import('./ui/screens/GameScreen'));
const CarromScreen = lazy(() => import('./ui/screens/CarromScreen'));
const HoleItScreen = lazy(() => import('./ui/screens/HoleItScreen'));
const StickyScreen = lazy(() => import('./ui/screens/StickyScreen'));
const NovaScreen = lazy(() => import('./ui/screens/NovaScreen'));
const ChessScreen = lazy(() => import('./ui/screens/ChessScreen'));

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
          <GameScreen />
        </Suspense>
      );
    case 'carrom':
      return (
        <Suspense fallback={<Loading label="Setting up the board…" />}>
          <CarromScreen />
        </Suspense>
      );
    case 'holeIt':
      return (
        <Suspense fallback={<Loading label="Opening the void…" />}>
          <HoleItScreen />
        </Suspense>
      );
    case 'sticky':
      return (
        <Suspense fallback={<Loading label="Gathering the horde…" />}>
          <StickyScreen />
        </Suspense>
      );
    case 'nova':
      return (
        <Suspense fallback={<Loading label="Fuelling the starfighter…" />}>
          <NovaScreen />
        </Suspense>
      );
    case 'chess':
      return (
        <Suspense fallback={<Loading label="Setting up the pieces…" />}>
          <ChessScreen />
        </Suspense>
      );
  }
}
