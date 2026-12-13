import { useServiceStatus } from '../../services/health';
import { useApp } from '../../state/appStore';
import { Button } from '../components/Button';
import { MenuShell } from '../components/MenuShell';
import { ServiceStatusBar } from '../components/ServiceStatusBar';

export function MainMenu() {
  const goTo = useApp((s) => s.goTo);
  const status = useServiceStatus();

  return (
    <MenuShell
      title="Frontier"
      subtitle="Lead a handful of survivors from a wilderness camp to a thriving civilization."
      footer={<ServiceStatusBar status={status} />}
    >
      <nav className="flex w-full max-w-sm flex-col gap-2" aria-label="Main menu">
        <Button variant="primary" onClick={() => goTo('newGame')} autoFocus>
          New game
        </Button>
        <Button disabled badge="Phase 9" title="Saving and loading arrive in Phase 9">
          Continue
        </Button>
        <Button disabled badge="Phase 10" title="Multiplayer arrives in Phase 10">
          Multiplayer
        </Button>
        <Button disabled badge="Phase 9" title="Accounts and profiles arrive in Phase 9">
          Profile
        </Button>
        <Button onClick={() => goTo('settings')}>Settings</Button>
      </nav>
    </MenuShell>
  );
}
