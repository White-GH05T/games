import { gameData, type SeasonDef } from '@frontier/game-data';
import { RESOURCE_ICONS } from './buildingIcons';
import { useHud } from '../../state/hudStore';
import { useWorld } from '../../state/worldStore';
import { labour } from './buildingModel';
import { populationSummary } from './survivorModel';
import { totalAway } from './expeditionModel';
import {
  NEED_LABELS,
  SOURCE_LABELS,
  STORAGE_LABELS,
  formatAmount,
  supplyOutlook,
  usedStorage,
  visibleResources,
  type SupplyOutlook,
} from './economyModel';
import { netFlow, type FlowSource } from '@frontier/simulation';

const outlookTone = (days: number | null): string =>
  days === null || days >= 5 ? 'text-ink' : days >= 2 ? 'text-ember' : 'text-danger';

const outlookText = (o: SupplyOutlook): string =>
  o.days === null ? '—' : o.days >= 99 ? '99+ d' : `${o.days} d`;

/**
 * Below the calendar: survivors, how long food, water and fuel last, and a chip per
 * resource. Each chip explains itself on hover or focus; the ledger panel has the detail.
 */
export function ResourceBar() {
  const economy = useHud((s) => s.economy);
  const difficulty = useHud((s) => s.difficulty);
  const calendar = useHud((s) => s.calendar);
  const weather = useHud((s) => s.weather);
  const toggleLedger = useHud((s) => s.toggleLedger);
  const buildings = useWorld((s) => s.buildings);
  const survivors = useWorld((s) => s.survivors);
  const togglePopulation = useWorld((s) => s.togglePopulation);
  const expeditions = useWorld((s) => s.expeditions);
  const toggleExpeditions = useWorld((s) => s.toggleExpeditions);
  if (!economy || !difficulty || !calendar) return null;
  const season = gameData.seasons[calendar.seasonIndex] as SeasonDef;
  const outlook = supplyOutlook(economy, gameData, season, difficulty, weather?.kind);
  const work = labour(gameData, buildings, economy.survivors);
  const people = populationSummary(survivors);

  return (
    <div
      className="pointer-events-none absolute top-16 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-start gap-1.5"
      data-testid="resource-bar"
    >
      <div className="panel pointer-events-auto flex items-center gap-3 px-3 py-1.5 text-xs">
        <button
          type="button"
          onClick={() => togglePopulation()}
          title="Survivors in the settlement (P for the population list)"
          data-testid="survivors"
          className="hover:text-ember"
        >
          <span className="text-ink-faint">Survivors </span>
          <span className="font-mono tabular-nums">{economy.survivors}</span>
        </button>
        <span
          title={`${work.workers} employed, ${work.builders} building. ${work.idle} without work wait at the camp.`}
          data-testid="idle-survivors"
        >
          <span className="text-ink-faint">Idle </span>
          <span className="font-mono tabular-nums">{work.idle}</span>
        </span>
        <span
          title="Average morale. Low morale slows work and keeps newcomers away."
          data-testid="morale"
        >
          <span className="text-ink-faint">Morale </span>
          <span
            className={`font-mono tabular-nums ${people.morale < 30 ? 'text-danger' : people.morale < 50 ? 'text-ember' : ''}`}
          >
            {people.total > 0 ? people.morale : '—'}
          </span>
        </span>
        <span
          title="Beds in finished buildings. Survivors without one sleep rough and rest poorly; spare beds draw newcomers."
          data-testid="housing"
        >
          <span className="text-ink-faint">Beds </span>
          <span
            className={`font-mono tabular-nums ${work.housing < economy.survivors ? 'text-ember' : ''}`}
          >
            {work.housing}
          </span>
        </span>
        {outlook.map((o) => (
          <span
            key={o.need}
            title={`${NEED_LABELS[o.need]} lasts about ${outlookText(o)} at today's rate, before spoilage`}
            data-testid={`outlook-${o.need}`}
          >
            <span className="text-ink-faint">{NEED_LABELS[o.need]} </span>
            <span className={`font-mono tabular-nums ${outlookTone(o.days)}`}>
              {outlookText(o)}
            </span>
          </span>
        ))}
        <button
          type="button"
          onClick={() => toggleExpeditions()}
          className="rounded px-1.5 py-0.5 text-ink-muted hover:bg-white/5 hover:text-ink"
          title="Send parties beyond the valley (X)"
          data-testid="expeditions-button"
        >
          Expeditions
          {expeditions.length > 0 ? (
            <span className="ml-1 font-mono text-ember tabular-nums" data-testid="expeditions-away">
              {totalAway(expeditions)} away
            </span>
          ) : null}
        </button>
        <button
          type="button"
          onClick={() => toggleLedger()}
          className="rounded px-1.5 py-0.5 text-ink-muted hover:bg-white/5 hover:text-ink"
          title="Open the ledger (L)"
        >
          Ledger
        </button>
      </div>

      {visibleResources(economy, gameData).map((id) => {
        const def = gameData.resources[id];
        const flows = economy.today.flows[id] ?? {};
        const today = netFlow(economy.today, id);
        const capacity = economy.capacity[def.storage];
        const used = usedStorage(economy, def.storage, gameData);
        return (
          <button
            key={id}
            type="button"
            onClick={() => toggleLedger(true)}
            className="group panel pointer-events-auto relative flex items-baseline gap-1.5 px-2.5 py-1.5 text-xs focus-visible:outline focus-visible:outline-ember"
            data-testid={`resource-${id}`}
            aria-label={`${def.name}: ${formatAmount(economy.stock[id])}`}
          >
            <span aria-hidden className="self-center text-[13px] leading-none">
              {RESOURCE_ICONS[id]}
            </span>
            <span className="text-ink-muted">{def.name}</span>
            <span className="font-mono tabular-nums" data-testid={`resource-${id}-amount`}>
              {formatAmount(economy.stock[id])}
            </span>
            {today !== 0 ? (
              <span
                className={`font-mono text-[10px] tabular-nums ${today < 0 ? 'text-danger' : 'text-moss'}`}
              >
                {formatAmount(today, true)}
              </span>
            ) : null}

            <span
              role="tooltip"
              className="panel invisible absolute top-full left-0 z-10 mt-1 w-56 p-3 text-left opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100"
            >
              <span className="block font-medium">{def.name}</span>
              <span className="mt-1 block text-ink-faint">{def.description}</span>
              <span className="mt-2 flex justify-between">
                <span className="text-ink-faint">{STORAGE_LABELS[def.storage]}</span>
                <span className="font-mono">
                  {formatAmount(used)} / {formatAmount(capacity)}
                </span>
              </span>
              {def.nutrition !== undefined ? (
                <span className="flex justify-between">
                  <span className="text-ink-faint">Nutrition</span>
                  <span className="font-mono">{def.nutrition} per unit</span>
                </span>
              ) : null}
              {def.spoilagePerDay > 0 ? (
                <span className="flex justify-between">
                  <span className="text-ink-faint">Spoils</span>
                  <span className="font-mono">
                    {Math.round(def.spoilagePerDay * 1000) / 10}% a day
                  </span>
                </span>
              ) : null}
              <span className="mt-2 block text-ink-faint">Today</span>
              {Object.keys(flows).length === 0 ? (
                <span className="block text-ink-faint">No change yet</span>
              ) : (
                (Object.entries(flows) as [FlowSource, number][]).map(([source, amount]) => (
                  <span key={source} className="flex justify-between">
                    <span>{SOURCE_LABELS[source]}</span>
                    <span className="font-mono">{formatAmount(amount, true)}</span>
                  </span>
                ))
              )}
              {economy.yesterday ? (
                <span className="mt-1 flex justify-between text-ink-faint">
                  <span>Yesterday</span>
                  <span className="font-mono">
                    {formatAmount(netFlow(economy.yesterday, id), true)}
                  </span>
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
