import { GamesPanel } from '../components/GamesPanel';
import { InstallApp } from '../components/InstallApp';
import { MenuShell } from '../components/MenuShell';

/** The home page: just the list of games. */
export function MainMenu() {
  return (
    <MenuShell title="Aruran Games" subtitle="Pick a game and play." wide>
      <div className="flex flex-col gap-4">
        <InstallApp />
        <GamesPanel />
      </div>
    </MenuShell>
  );
}
