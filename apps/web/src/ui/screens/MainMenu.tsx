import { useState } from 'react';
import { listSaves } from '../../game/saves';
import { useServiceStatus } from '../../services/health';
import { useApp } from '../../state/appStore';
import { Button } from '../components/Button';
import { GamesPanel } from '../components/GamesPanel';
import { MenuShell } from '../components/MenuShell';
import { ServiceStatusBar } from '../components/ServiceStatusBar';
import { resumeSave } from './LoadGame';

export function MainMenu() {
  const goTo = useApp((s) => s.goTo);
  const status = useServiceStatus();
  const [latest] = useState(() => listSaves()[0] ?? null);
  // On phones the games panel comes first; focusing "New game" would scroll it away.
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);

  return (
    <MenuShell
      title="Frontier"
      subtitle="Lead a handful of survivors from a wilderness camp to a thriving civilization."
      footer={<ServiceStatusBar status={status} />}
      wide
    >
      <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
        <nav className="flex w-full max-w-sm flex-col gap-2" aria-label="Main menu">
          <Button variant="primary" onClick={() => goTo('newGame')} autoFocus={!touch}>
            New game
          </Button>
          <Button
            disabled={!latest}
            onClick={() => latest && resumeSave(latest)}
            title={latest ? `Resume settlement “${latest.seed}”` : 'No saved games yet'}
            data-testid="continue"
          >
            Continue
          </Button>
          <Button disabled={!latest} onClick={() => goTo('loadGame')} data-testid="load-game">
            Load game
          </Button>
          <Button disabled badge="Phase 10" title="Multiplayer arrives in Phase 10">
            Multiplayer
          </Button>
          <Button disabled badge="Phase 9" title="Accounts and profiles arrive in Phase 9">
            Profile
          </Button>
          <Button onClick={() => goTo('settings')}>Settings</Button>
        </nav>
        <div className="order-first w-full md:order-none md:max-w-md">
          <GamesPanel />
        </div>
      </div>
    </MenuShell>
  );
}
