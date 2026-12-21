import { useApp } from '../../state/appStore';
import { Button } from '../components/Button';
import { MenuShell } from '../components/MenuShell';
import { SettingsPanel } from '../components/SettingsPanel';

export function SettingsScreen() {
  const goTo = useApp((s) => s.goTo);
  return (
    <MenuShell title="Settings">
      <SettingsPanel
        footer={
          <Button variant="primary" onClick={() => goTo('frontierMenu')}>
            Done
          </Button>
        }
      />
    </MenuShell>
  );
}
