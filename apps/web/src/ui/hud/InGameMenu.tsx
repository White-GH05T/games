import { useState } from 'react';
import { Button } from '../components/Button';
import { SettingsPanel } from '../components/SettingsPanel';

export function InGameMenu(props: { onResume: () => void; onExit: () => void }) {
  const [view, setView] = useState<'main' | 'settings'>('main');
  return (
    <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-night/60 p-4">
      {view === 'main' ? (
        <div
          className="panel flex w-full max-w-xs flex-col gap-2 p-5"
          role="dialog"
          aria-label="Game menu"
        >
          <h2 className="mb-2 font-display text-2xl">Menu</h2>
          <Button variant="primary" onClick={props.onResume} autoFocus>
            Resume
          </Button>
          <Button disabled badge="Phase 9">
            Save game
          </Button>
          <Button onClick={() => setView('settings')}>Settings</Button>
          <Button variant="ghost" onClick={props.onExit}>
            Exit to main menu
          </Button>
          <p className="mt-2 text-xs text-ink-faint">
            Progress is not saved yet (saving arrives in Phase 9).
          </p>
        </div>
      ) : (
        <div className="w-full max-w-2xl">
          <SettingsPanel
            footer={
              <Button variant="primary" onClick={() => setView('main')}>
                Back
              </Button>
            }
          />
        </div>
      )}
    </div>
  );
}
