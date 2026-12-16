import { useWorld } from '../../state/worldStore';

/** While choosing where to send a scout: who is going and how to cancel. */
export function ScoutHint({ onCancel }: { onCancel: () => void }) {
  const scouting = useWorld((s) => s.scouting);
  const name = useWorld((s) => s.survivors.find((v) => v.id === s.scouting)?.name);
  if (scouting === null) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-16 flex justify-center px-3">
      <div
        className="panel pointer-events-auto max-w-md px-4 py-2 text-xs"
        role="status"
        data-testid="scout-hint"
      >
        <div className="font-display text-base">Send {name ?? 'a scout'} scouting</div>
        <div className="mt-0.5 text-ink-muted">
          Click a spot on the map, even in the dark. They see far around them on the way, camp out
          at night, and go back to work once they get there. Click a ruin you have found to have
          them search it.
        </div>
        <div className="mt-1 flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="rounded px-2 py-0.5 text-ink-muted hover:text-ink"
          >
            Cancel (Esc)
          </button>
        </div>
      </div>
    </div>
  );
}
