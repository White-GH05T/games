import { gameData, type BuildingId } from '@frontier/game-data';
import { useHud } from '../../state/hudStore';
import { useWorld } from '../../state/worldStore';
import { costLines, formatCost } from './buildingModel';

/** Explains the green tiles shown while placing this kind of building. */
export function suitabilityLegend(type: BuildingId): string {
  const production = gameData.buildings[type].levels[0]?.production;
  if (production?.type === 'gather') {
    const names = [
      ...new Set(
        production.nodeKinds.map((k) =>
          gameData.resources[gameData.nodeKinds[k].resource].name.toLowerCase(),
        ),
      ),
    ];
    return `Green tiles fit it: the brighter, the more ${names.join(' and ')} within reach.`;
  }
  if (production?.type === 'farm') {
    return 'Green tiles fit it: the brighter, the richer the soil (water nearby helps).';
  }
  if (gameData.buildings[type].barrier) {
    return 'Green tiles show where it fits. Close the ring: raiders break through a wall rather than walk far round it.';
  }
  return 'Green tiles show where it fits.';
}

/** While placing: what is being placed, whether it fits here and why not, and the keys. */
export function PlacementHint({ onCancel }: { onCancel: () => void }) {
  const placement = useWorld((s) => s.placement);
  const economy = useHud((s) => s.economy);
  const difficulty = useHud((s) => s.difficulty);
  if (!placement || !difficulty) return null;
  const def = gameData.buildings[placement.type];
  const cost = costLines(gameData, def, 1, difficulty, economy);
  const short = cost.find((c) => !c.affordable);
  const check = placement.check;
  const state = !check ? 'none' : check.ok && !short ? 'valid' : 'invalid';

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-16 flex justify-center px-3">
      <div
        className="panel pointer-events-auto max-w-md px-4 py-2 text-xs"
        role="status"
        data-testid="placement-hint"
        data-state={state}
      >
        <div className="flex items-baseline justify-between gap-4">
          <span className="font-display text-base">{def.name}</span>
          <span className={`font-mono ${short ? 'text-danger' : 'text-ink-muted'}`}>
            {formatCost(cost)}
          </span>
        </div>
        <div
          className={`mt-0.5 ${state === 'valid' ? 'text-moss' : state === 'invalid' ? 'text-danger' : 'text-ink-muted'}`}
          data-testid="placement-reason"
        >
          {!check
            ? 'Point at the map to choose a site.'
            : !check.ok
              ? check.reason
              : short
                ? `Not enough ${short.name.toLowerCase()}.`
                : 'Good site. Click to build.'}
        </div>
        <div className="mt-0.5 text-ink-muted" data-testid="placement-legend">
          {suitabilityLegend(placement.type)}
        </div>
        <div className="mt-1 flex items-center justify-between gap-3 text-ink-faint">
          <span>
            {def.barrier
              ? 'Click tile after tile to build a wall · R rotate · Esc or right-click when done'
              : 'R rotate · Shift+click build several · Esc or right-click cancel'}
          </span>
          <button
            type="button"
            onClick={onCancel}
            className="rounded px-1.5 text-ink-muted hover:bg-white/5 hover:text-ink"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
