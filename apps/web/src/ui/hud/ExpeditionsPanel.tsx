import { DESTINATION_IDS, gameData, type DestinationId } from '@frontier/game-data';
import type { Command } from '@frontier/shared';
import type { ExpeditionView } from '@frontier/simulation';
import { useEffect, useState } from 'react';
import { useHud } from '../../state/hudStore';
import { useWorld } from '../../state/worldStore';
import { formatAmount } from './economyModel';
import {
  candidates,
  dangerLabel,
  findNames,
  formatDays,
  haulText,
  leastDays,
  logText,
  phaseText,
  plannedDays,
  rationCheck,
  returnText,
  searchDaysFor,
} from './expeditionModel';
import { points } from './survivorModel';

const TONE_CLASS = { low: 'text-moss', mid: 'text-ember', high: 'text-danger' } as const;

function Away({ e, tick, onRecall }: { e: ExpeditionView; tick: number; onRecall(): void }) {
  const haul = haulText(gameData, e.haul);
  return (
    <li className="rounded border border-edge p-2" data-testid={`expedition-${e.id}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm text-ink" data-testid="expedition-phase">
            {phaseText(gameData, e)}
          </div>
          <div className="text-ink-faint">
            {returnText(gameData, e, tick)} · rations for {formatDays(e.rationDays)}
          </div>
        </div>
        {e.phase !== 'returning' ? (
          <button
            type="button"
            onClick={onRecall}
            className="shrink-0 rounded border border-edge px-2 py-1 text-ink hover:border-ember/60"
            data-testid="expedition-recall"
          >
            Call back
          </button>
        ) : null}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
        {e.members.map((m) => (
          <li key={m.id}>
            {m.name}{' '}
            <span className={points(m.health) < 35 ? 'text-danger' : 'text-ink-faint'}>
              {points(m.health)}♥
            </span>
            {m.condition ? (
              <span className="text-ember">
                {' '}
                {m.condition === 'injury'
                  ? 'injured'
                  : gameData.diseases[m.condition].name.toLowerCase()}
              </span>
            ) : null}
          </li>
        ))}
        {e.lost.map((name) => (
          <li key={name} className="text-ink-faint line-through">
            {name}
          </li>
        ))}
      </ul>
      <div className="mt-1 text-ink-muted" data-testid="expedition-haul">
        {haul ? `Carrying ${haul}` : 'Nothing found yet'}
      </div>
      {e.log.length > 0 ? (
        <ul className="mt-1 space-y-0.5 text-ink-faint">
          {e.log.slice(-4).map((entry, i) => (
            <li key={`${entry.tick}-${i}`}>· {logText(gameData, entry)}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * Expeditions beyond the valley: parties away (where they are, how they fare, what they
 * carry) and a planner to send a new one: destination, party and days of rations.
 * Toggled with X or from the resource bar.
 */
export function ExpeditionsPanel({ send }: { send(command: Command): void }) {
  const open = useWorld((s) => s.expeditionsOpen);
  const toggle = useWorld((s) => s.toggleExpeditions);
  const expeditions = useWorld((s) => s.expeditions);
  const survivors = useWorld((s) => s.survivors);
  const economy = useHud((s) => s.economy);
  const calendar = useHud((s) => s.calendar);
  const [destination, setDestination] = useState<DestinationId>('riverMeadows');
  const [party, setParty] = useState<number[]>([]);
  const dest = gameData.expeditions.destinations[destination];
  const [days, setDays] = useState(plannedDays(dest));
  const rules = gameData.expeditions;

  // Forget anyone chosen who has since left, died or gone away.
  useEffect(() => {
    setParty((p) => p.filter((id) => survivors.some((s) => s.id === id)));
  }, [survivors]);

  if (!open || !economy || !calendar) return null;
  const pool = candidates(gameData, survivors, dest);
  const check = rationCheck(gameData, economy, Math.max(1, party.length), days);
  const searching = searchDaysFor(dest, days);
  const full = expeditions.length >= rules.maxActive;
  const danger = dangerLabel(dest.danger);
  const problem = full
    ? `No more than ${rules.maxActive} expeditions can be away at once.`
    : party.length === 0
      ? 'Choose who is to go.'
      : party.length >= survivors.length
        ? 'Someone has to stay behind.'
        : !check.enoughFood
          ? 'Not enough food in the stores for these rations.'
          : !check.enoughWater
            ? 'Not enough water in the stores for these rations.'
            : null;

  const choose = (id: DestinationId) => {
    setDestination(id);
    setDays(plannedDays(rules.destinations[id]));
  };
  const toggleMember = (id: number) =>
    setParty((p) =>
      p.includes(id) ? p.filter((v) => v !== id) : p.length < rules.maxParty ? [...p, id] : p,
    );
  const launch = () => {
    send({ type: 'launchExpedition', destination, members: party, supplyDays: days });
    setParty([]);
  };

  return (
    <aside
      className="panel pointer-events-auto absolute top-28 left-3 flex max-h-[calc(100%-13rem)] w-[min(32rem,calc(100%-1.5rem))] flex-col overflow-y-auto p-4 text-xs"
      aria-label="Expeditions"
      data-testid="expeditions-panel"
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg leading-tight">Expeditions</h2>
          <div className="text-ink-faint">
            Send a party beyond the valley with food and water. They may come back with much,
            little, or not at all.
          </div>
        </div>
        <button
          type="button"
          onClick={() => toggle(false)}
          className="rounded px-1.5 text-base text-ink-muted hover:text-ink"
          aria-label="Close expeditions"
        >
          ×
        </button>
      </div>

      {expeditions.length > 0 ? (
        <section className="mb-3">
          <h3 className="mb-1 text-ink-muted">Away</h3>
          <ul className="space-y-1.5">
            {expeditions.map((e) => (
              <Away
                key={e.id}
                e={e}
                tick={calendar.tick}
                onRecall={() => send({ type: 'recallExpedition', expedition: e.id })}
              />
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h3 className="mb-1 text-ink-muted">Plan an expedition</h3>
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Destination">
          {DESTINATION_IDS.map((id) => {
            const d = rules.destinations[id];
            const tone = dangerLabel(d.danger);
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={id === destination}
                onClick={() => choose(id)}
                className={`rounded border px-2 py-1.5 text-left ${id === destination ? 'border-ember/70 bg-white/5' : 'border-edge hover:border-ember/40'}`}
                data-testid={`destination-${id}`}
              >
                <div className="text-ink">{d.name}</div>
                <div className="text-ink-faint">
                  {formatDays(d.travelDays)} away ·{' '}
                  <span className={TONE_CLASS[tone.tone]}>{tone.label}</span>
                </div>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-ink-muted">{dest.description}</p>
        <p className="mt-1 text-ink-faint">
          {formatDays(dest.travelDays)} each way, {formatDays(dest.searchDays)} of searching ·{' '}
          <span className={TONE_CLASS[danger.tone]}>{danger.label}</span> · may find{' '}
          {findNames(gameData, dest).join(', ').toLowerCase()} · best led by someone skilled in{' '}
          {gameData.skills[dest.skill].name.toLowerCase()}
        </p>

        <h4 className="mt-3 mb-1 text-ink-muted">
          Party ({party.length}/{rules.maxParty})
        </h4>
        <ul
          className="max-h-40 overflow-y-auto rounded border border-edge"
          data-testid="expedition-candidates"
        >
          {pool.map(({ survivor, level, unfit }) => (
            <li key={survivor.id}>
              <label
                className={`flex items-center gap-2 px-2 py-1 ${unfit ? 'opacity-50' : 'hover:bg-white/5'}`}
              >
                <input
                  type="checkbox"
                  checked={party.includes(survivor.id)}
                  disabled={unfit !== null}
                  onChange={() => toggleMember(survivor.id)}
                  data-testid={`expedition-member-${survivor.id}`}
                />
                <span className="flex-1 text-ink">{survivor.name}</span>
                <span className="text-ink-faint">
                  {gameData.skills[dest.skill].name} {level}
                </span>
                <span className="w-10 text-right text-ink-faint">{points(survivor.health)}♥</span>
                {unfit ? <span className="text-ember">{unfit}</span> : null}
              </label>
            </li>
          ))}
        </ul>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-ink-muted">Rations</span>
          <button
            type="button"
            onClick={() => setDays((d) => Math.max(leastDays(dest), d - 1))}
            disabled={days <= leastDays(dest)}
            className="rounded border border-edge px-2 disabled:opacity-40"
            aria-label="Fewer days of rations"
          >
            −
          </button>
          <span className="font-mono tabular-nums" data-testid="expedition-days">
            {days} days
          </span>
          <button
            type="button"
            onClick={() => setDays((d) => Math.min(rules.maxSupplyDays, d + 1))}
            disabled={days >= rules.maxSupplyDays}
            className="rounded border border-edge px-2 disabled:opacity-40"
            aria-label="More days of rations"
          >
            +
          </button>
          <span className="text-ink-faint">
            {formatAmount(check.nutrition)} nutrition,{' '}
            <span className={check.enoughWater ? '' : 'text-danger'}>
              {formatAmount(check.water)} water
            </span>
          </span>
        </div>
        <p className="mt-1 text-ink-faint">
          {searching >= dest.searchDays
            ? days > plannedDays(dest)
              ? 'Enough for the full search, with some to spare for delays.'
              : 'Enough for the full search and the way home.'
            : searching > 0
              ? `Enough for only ${formatDays(searching)} of searching.`
              : 'Only enough to get there and back: they will turn round on arrival.'}
        </p>

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-ember" data-testid="expedition-problem">
            {problem ?? ''}
          </span>
          <button
            type="button"
            onClick={launch}
            disabled={problem !== null}
            className="rounded border border-ember/60 bg-ember/15 px-3 py-1.5 text-ink hover:bg-ember/25 disabled:cursor-not-allowed disabled:opacity-40"
            data-testid="expedition-launch"
          >
            Set out
          </button>
        </div>
      </section>
    </aside>
  );
}
