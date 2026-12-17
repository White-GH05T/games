import { gameData } from '@frontier/game-data';
import { useWorld } from '../../state/worldStore';
import { TASK_LABELS, needLines, points, populationSummary } from './survivorModel';

/**
 * The whole settlement at a glance: counts by occupation and a row per survivor with
 * their trade, activity and condition. Clicking a row selects that survivor. Toggled
 * with P or from the resource bar.
 */
export function PopulationPanel({ onSelect }: { onSelect(id: number): void }) {
  const open = useWorld((s) => s.populationOpen);
  const survivors = useWorld((s) => s.survivors);
  const selected = useWorld((s) => s.selectedSurvivor);
  const toggle = useWorld((s) => s.togglePopulation);
  if (!open) return null;
  const summary = populationSummary(survivors);
  const rows = [...survivors].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <aside
      className="panel pointer-events-auto absolute top-28 left-3 flex max-h-[calc(100%-9rem)] w-[min(30rem,calc(100%-1.5rem))] flex-col p-4 text-xs"
      aria-label="Population"
      data-testid="population-panel"
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg leading-tight">Population</h2>
          <div className="text-ink-faint" data-testid="population-summary">
            {summary.total} survivors · {summary.employed} employed · {summary.builders} building ·{' '}
            {summary.idle} idle
            {summary.homeless > 0 ? ` · ${summary.homeless} without a bed` : ''}
          </div>
          <div className="text-ink-faint">
            Average health {summary.health} · morale {summary.morale}
            {summary.inDanger > 0 ? (
              <span className="text-danger"> · {summary.inDanger} in danger</span>
            ) : null}
            {summary.sick > 0 ? (
              <span className="text-ember" data-testid="population-sick">
                {' '}
                · {summary.sick} ill
              </span>
            ) : null}
            {summary.injured > 0 ? (
              <span className="text-ember"> · {summary.injured} injured</span>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={() => toggle(false)}
          className="rounded px-1.5 text-base text-ink-muted hover:text-ink"
          aria-label="Close population"
        >
          ×
        </button>
      </div>
      <div className="-mx-1 overflow-y-auto">
        <table className="w-full border-collapse [&_td]:px-1 [&_th]:px-1">
          <thead className="text-left text-ink-faint">
            <tr>
              <th className="font-normal">Name</th>
              <th className="font-normal">Trade</th>
              <th className="font-normal">Doing</th>
              <th className="text-right font-normal" title="Health">
                HP
              </th>
              <th className="text-right font-normal">Morale</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const danger = needLines(s).some((n) => n.tone === 'danger');
              return (
                <tr
                  key={s.id}
                  className={`cursor-pointer hover:bg-white/5 ${s.id === selected ? 'bg-ember/10' : ''}`}
                  onClick={() => onSelect(s.id)}
                  data-testid="population-row"
                >
                  <td className={danger ? 'text-danger' : ''}>{s.name}</td>
                  <td>
                    <span
                      className="mr-1 inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: gameData.professions[s.profession].color }}
                    />
                    {gameData.professions[s.profession].name}
                  </td>
                  <td className="text-ink-muted">
                    {s.condition ? (
                      <span className="text-ember">
                        {s.condition.kind === 'injury'
                          ? 'Injured'
                          : gameData.diseases[s.condition.kind].name}
                        {' · '}
                      </span>
                    ) : null}
                    {TASK_LABELS[s.task]}
                  </td>
                  <td className="text-right font-mono tabular-nums">{points(s.health)}</td>
                  <td className="text-right font-mono tabular-nums">{points(s.morale)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </aside>
  );
}
