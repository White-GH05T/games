import { gameData, type WorldSizeId } from '@frontier/game-data';
import { useState } from 'react';
import { deleteSave, describeSaveDate, listSaves, type SaveSummary } from '../../game/saves';
import { useApp } from '../../state/appStore';
import { savedAgo } from '../hud/InGameMenu';
import { Button } from '../components/Button';
import { MenuShell } from '../components/MenuShell';

const WORLD_SIZE_LABEL: Record<WorldSizeId, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
};

/** Starts a saved single-player game. */
export function resumeSave(save: SaveSummary): void {
  useApp.getState().startGame({
    seed: save.seed,
    difficulty: save.difficulty,
    worldSize: save.worldSize,
    host: 'local',
    saveId: save.id,
    resume: true,
  });
}

/** Saved games in this browser: load or delete. */
export function LoadGame() {
  const goTo = useApp((s) => s.goTo);
  const [saves, setSaves] = useState(() => listSaves());
  const [confirming, setConfirming] = useState<string | null>(null);
  const now = Date.now();

  return (
    <MenuShell title="Load game" subtitle="Saved settlements in this browser.">
      {saves.length === 0 ? (
        <p className="text-ink-muted" data-testid="no-saves">
          No saved games yet. Games save themselves every two in-game hours, when you leave the tab
          and when you exit.
        </p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="save-list">
          {saves.map((save) => (
            <li
              key={save.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-edge bg-surface/60 p-4"
              data-testid="save-row"
            >
              <div className="min-w-0">
                <div className="truncate font-medium">Settlement “{save.seed}”</div>
                <div className="mt-0.5 text-xs text-ink-muted">
                  {describeSaveDate(save.tick)} ·{' '}
                  {gameData.difficulties[save.difficulty]?.name ?? save.difficulty} ·{' '}
                  {WORLD_SIZE_LABEL[save.worldSize]} world
                </div>
                <div className="mt-1 flex flex-wrap gap-3 text-xs" data-testid="save-contents">
                  <span>
                    {save.survivors} survivor{save.survivors === 1 ? '' : 's'}
                  </span>
                  {save.food !== undefined && <span>{save.food} food</span>}
                  {save.buildings !== undefined && (
                    <span>
                      {save.buildings} building{save.buildings === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <div className="text-xs text-ink-faint">Saved {savedAgo(save.savedAt, now)}</div>
              </div>
              <div className="flex gap-2">
                {confirming === save.id ? (
                  <>
                    <Button
                      variant="ghost"
                      className="text-danger"
                      onClick={() => {
                        deleteSave(save.id);
                        setSaves(listSaves());
                        setConfirming(null);
                      }}
                    >
                      Delete for good
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirming(null)}>
                      Keep
                    </Button>
                  </>
                ) : (
                  <>
                    <Button variant="primary" onClick={() => resumeSave(save)}>
                      Load
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirming(save.id)}>
                      Delete
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-8">
        <Button onClick={() => goTo('frontierMenu')}>Back</Button>
      </div>
    </MenuShell>
  );
}
