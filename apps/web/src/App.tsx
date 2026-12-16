import { lazy, Suspense } from 'react';
import { useApp } from './state/appStore';
import { MainMenu } from './ui/screens/MainMenu';
import { LoadGame } from './ui/screens/LoadGame';
import { NewGame } from './ui/screens/NewGame';
import { SettingsScreen } from './ui/screens/SettingsScreen';

// The 3D game (Babylon.js) is code-split so menus load instantly.
const GameScreen = lazy(() => import('./ui/screens/GameScreen'));

export function App() {
  const screen = useApp((s) => s.screen);
  switch (screen) {
    case 'menu':
      return <MainMenu />;
    case 'newGame':
      return <NewGame />;
    case 'loadGame':
      return <LoadGame />;
    case 'settings':
      return <SettingsScreen />;
    case 'game':
      return (
        <Suspense
          fallback={
            <div className="menu-backdrop grid h-full place-items-center text-ink-muted">
              Loading game engine…
            </div>
          }
        >
          <GameScreen />
        </Suspense>
      );
  }
}
