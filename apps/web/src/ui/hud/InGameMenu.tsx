import { useEffect, useState } from 'react';
import { useHud } from '../../state/hudStore';
import { Button } from '../components/Button';
import { SettingsPanel } from '../components/SettingsPanel';

/** "just now", "5 minutes ago", or a clock time for older saves. */
export function savedAgo(savedAt: number, now: number): string {
  const minutes = Math.floor((now - savedAt) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  return new Date(savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function InGameMenu(props: {
  onResume: () => void;
  onSave: () => void;
  onExit: () => void;
}) {
  const [view, setView] = useState<'main' | 'settings'>('main');
  const canSave = useHud((s) => s.canSave);
  const lastSaved = useHud((s) => s.lastSaved);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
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
          <Button
            onClick={props.onSave}
            disabled={!canSave}
            data-testid="save-game"
            title={canSave ? 'Save to this browser' : undefined}
          >
            Save game
          </Button>
          <Button onClick={() => setView('settings')}>Settings</Button>
          <Button variant="ghost" onClick={props.onExit}>
            {canSave ? 'Save and exit to main menu' : 'Exit to main menu'}
          </Button>
          <p className="mt-2 text-xs text-ink-faint" data-testid="save-status">
            {canSave
              ? `${lastSaved ? `Last saved ${savedAgo(lastSaved, now)}.` : 'Not saved yet.'} The game also saves itself every two in-game hours and when you leave the tab. Saves stay in this browser.`
              : 'Games hosted on the game server cannot be saved yet.'}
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
