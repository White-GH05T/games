import { STORAGE_KIND_IDS, gameData, type SeasonDef } from '@frontier/game-data';
import { NEED_IDS, activeModifiers, type LedgerDay } from '@frontier/simulation';
import { useHud } from '../../state/hudStore';
import {
  NEED_LABELS,
  SOURCE_LABELS,
  STORAGE_LABELS,
  describeModifier,
  formatAmount,
  ledgerRows,
  usedSources,
  usedStorage,
} from './economyModel';

const signedClass = (value: number) =>
  value < 0 ? 'text-danger' : value > 0 ? 'text-moss' : 'text-ink-faint';

function Unmet({ day, label }: { day: LedgerDay; label: string }) {
  const unmet = NEED_IDS.filter((need) => (day.unmet[need] ?? 0) > 0);
  if (unmet.length === 0) return null;
  return (
    <p className="mt-1 text-danger">
      {label}:{' '}
      {unmet
        .map((need) => `${NEED_LABELS[need]} short by ${formatAmount(day.unmet[need] ?? 0)}`)
        .join(' · ')}
      {unmet.includes('food') ? ' (nutrition)' : ''}
    </p>
  );
}

/**
 * Where every resource went today and yesterday, by source, with storage use and the
 * modifiers in effect. Toggled with L or from the resource bar.
 */
export function LedgerPanel() {
  const open = useHud((s) => s.ledgerOpen);
  const economy = useHud((s) => s.economy);
  const difficulty = useHud((s) => s.difficulty);
  const calendar = useHud((s) => s.calendar);
  const weather = useHud((s) => s.weather);
  const toggleLedger = useHud((s) => s.toggleLedger);
  if (!open || !economy || !difficulty || !calendar) return null;
  const season = gameData.seasons[calendar.seasonIndex] as SeasonDef;
  const modifiers = activeModifiers(difficulty, season.id, gameData, weather?.kind);
  const rows = ledgerRows(economy);
  const sources = usedSources(economy.today);

  return (
    <aside
      className="panel pointer-events-auto absolute top-28 left-3 max-h-[calc(100%-9rem)] w-[min(34rem,calc(100%-1.5rem))] overflow-y-auto p-4 text-xs"
      aria-label="Ledger"
      data-testid="ledger-panel"
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg leading-tight">Ledger</h2>
          <div className="text-ink-faint">Day {economy.today.day} so far</div>
        </div>
        <button
          type="button"
          onClick={() => toggleLedger(false)}
          className="rounded px-1.5 text-base text-ink-muted hover:text-ink"
          aria-label="Close the ledger"
        >
          ×
        </button>
      </div>

      <table className="w-full border-collapse text-right">
        <thead className="text-ink-faint">
          <tr>
            <th className="py-1 text-left font-normal">Resource</th>
            <th className="font-normal">Held</th>
            {sources.map((source) => (
              <th key={source} className="font-normal">
                {SOURCE_LABELS[source]}
              </th>
            ))}
            <th className="font-normal">Today</th>
            <th className="font-normal">Yesterday</th>
          </tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {rows.map((row) => (
            <tr
              key={row.resource}
              className="border-t border-white/5"
              data-testid={`ledger-${row.resource}`}
            >
              <td className="py-1 text-left font-sans">{gameData.resources[row.resource].name}</td>
              <td>{formatAmount(row.stock)}</td>
              {sources.map((source) => {
                const value = row.bySource[source];
                return (
                  <td
                    key={source}
                    className={value === undefined ? 'text-ink-faint' : signedClass(value)}
                  >
                    {value === undefined ? '·' : formatAmount(value, true)}
                  </td>
                );
              })}
              <td className={signedClass(row.today)}>
                {row.today === 0 ? '·' : formatAmount(row.today, true)}
              </td>
              <td
                className={row.yesterday === null ? 'text-ink-faint' : signedClass(row.yesterday)}
              >
                {row.yesterday === null ? '·' : formatAmount(row.yesterday, true)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <Unmet day={economy.today} label="Today" />
      {economy.yesterday ? <Unmet day={economy.yesterday} label="Yesterday" /> : null}

      <h3 className="mt-4 mb-1 text-ink-faint">Storage</h3>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {STORAGE_KIND_IDS.map((kind) => {
          const used = usedStorage(economy, kind, gameData);
          const capacity = economy.capacity[kind];
          const fill = capacity > 0 ? Math.min(1, used / capacity) : 1;
          return (
            <div key={kind}>
              <div className="flex justify-between">
                <span>{STORAGE_LABELS[kind]}</span>
                <span className="font-mono text-ink-muted">
                  {formatAmount(used)} / {formatAmount(capacity)}
                </span>
              </div>
              <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full ${fill >= 0.95 ? 'bg-danger' : 'bg-ember'}`}
                  style={{ width: `${fill * 100}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <h3 className="mt-4 mb-1 text-ink-faint">Modifiers</h3>
      {modifiers.length === 0 ? (
        <p className="text-ink-faint">None in effect.</p>
      ) : (
        <ul>
          {modifiers.map((m) => (
            <li key={m.id} className="flex justify-between">
              <span>{m.label}</span>
              <span className="font-mono">{describeModifier(m)}</span>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 text-ink-faint">
        Production comes from staffed gathering huts and workshops during working hours (07:00 to
        18:00), less whatever does not fit in storage.
      </p>
    </aside>
  );
}
