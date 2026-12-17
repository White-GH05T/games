import { gameData } from '@frontier/game-data';
import { MILLI } from '@frontier/simulation';
import { useEffect, useState } from 'react';
import { useHud } from '../../state/hudStore';
import { useWorld } from '../../state/worldStore';
import { Button } from '../components/Button';
import {
  FARM_STAGE_LABELS,
  STATUS_INFO,
  costLines,
  currentLevel,
  describeLevel,
  farmLines,
  formatCost,
  nextLevel,
} from './buildingModel';
import { formatAmount } from './economyModel';
import { BUILDING_ICONS } from './buildingIcons';
import { panelAnchor } from './panelAnchor';

export interface BuildingActions {
  close(): void;
  upgrade(id: number): void;
  demolish(id: number): void;
  /** Sets how many of the building's jobs should be filled. */
  setWorkers(id: number, workers: number): void;
  /** Chooses what a field grows next. */
  setCrop(id: number, crop: string): void;
  /** Whether a gathering building moves itself when its resources run out. */
  setAutoRelocate(id: number, enabled: boolean): void;
  /** Moves a gathering building to the best site near the camp now. */
  relocate(id: number): void;
  selectSurvivor(id: number): void;
}

const toneClass = {
  good: 'text-moss',
  neutral: 'text-ink',
  warning: 'text-ember',
  danger: 'text-danger',
} as const;

function Bar({ value, tone }: { value: number; tone: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
      <div
        className={`h-full rounded-full ${tone}`}
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </div>
  );
}

/** Details and orders for the selected building. */
export function BuildingPanel({ actions }: { actions: BuildingActions }) {
  const id = useWorld((s) => s.selectedBuilding);
  const building = useWorld((s) => s.buildings.find((b) => b.id === s.selectedBuilding));
  const survivors = useWorld((s) => s.survivors);
  const economy = useHud((s) => s.economy);
  const difficulty = useHud((s) => s.difficulty);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => setConfirming(false), [id]);
  if (!building || !difficulty) return null;

  const def = gameData.buildings[building.type];
  const level = currentLevel(gameData, building);
  const next = nextLevel(gameData, building);
  const construction = building.construction;
  const target = construction ? def.levels[construction.targetLevel - 1] : undefined;
  const status =
    building.status === 'missingInputs' && level?.production?.type === 'care'
      ? {
          label: 'No medicine',
          tone: 'warning' as const,
          hint: "Patients still suffer less in a healer's care. An herbalist's hut makes medicine.",
        }
      : STATUS_INFO[building.status];
  const health = building.health / building.maxHealth;
  const upgradeCost = next ? costLines(gameData, def, building.level + 1, difficulty, economy) : [];
  const canUpgrade = !!next && !construction && upgradeCost.every((c) => c.affordable);
  const slots = level?.workers ?? 0;
  const staff = survivors.filter((s) => s.job === building.id);
  const crew = survivors.filter((s) => s.site === building.id);
  const patients = survivors.filter((s) => s.patientAt === building.id);
  const people = (list: typeof staff, testid: string) =>
    list.length > 0 ? (
      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5" data-testid={testid}>
        {list.map((s) => (
          <button
            key={s.id}
            type="button"
            className="text-ink-muted underline decoration-dotted underline-offset-2 hover:text-ember"
            onClick={() => actions.selectSurvivor(s.id)}
          >
            {s.name}
          </button>
        ))}
      </div>
    ) : null;

  return (
    <aside
      // Floats above its building: the world overlay positions it every frame.
      ref={(el) => {
        panelAnchor.el = el;
      }}
      style={{ visibility: 'hidden', left: 0, top: 0 }}
      className="panel building-callout pointer-events-auto absolute max-h-[min(30rem,calc(100vh-12rem))] w-72 overflow-y-auto p-4 text-xs"
      aria-label="Building details"
      data-testid="building-panel"
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg leading-tight">
            <span aria-hidden className="mr-1.5 text-base">
              {BUILDING_ICONS[building.type]}
            </span>
            {def.name}
          </h2>
          <div className="text-ink-faint">
            {[
              level ? (level.name !== def.name ? level.name : null) : 'Foundations',
              building.level > 0 && def.levels.length > 1
                ? `level ${building.level} of ${def.levels.length}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        <button
          type="button"
          onClick={actions.close}
          className="rounded px-1.5 text-base text-ink-muted hover:text-ink"
          aria-label="Close building details"
        >
          ×
        </button>
      </div>

      <div className={`font-medium ${toneClass[status.tone]}`} data-testid="building-status">
        {status.label}
      </div>
      {status.hint ? <p className="mt-0.5 text-ink-muted">{status.hint}</p> : null}

      {construction && target ? (
        <div className="mt-3" data-testid="building-construction">
          <div className="mb-1 flex justify-between">
            <span className="text-ink-faint">
              {construction.targetLevel === 1 ? 'Construction' : `Upgrading to ${target.name}`}
            </span>
            <span className="font-mono">
              {Math.floor(construction.progress / MILLI)} / {construction.required / MILLI}{' '}
              builder-h
            </span>
          </div>
          <Bar value={construction.progress / construction.required} tone="bg-ember" />
          <div className="mt-1 text-ink-faint">
            {building.builders > 0
              ? `${building.builders} builder${building.builders === 1 ? '' : 's'} assigned`
              : 'No builders free'}{' '}
            · up to {target.maxBuilders}
          </div>
          {people(crew, 'building-builder-names')}
        </div>
      ) : null}

      <div className="mt-3">
        <div className="mb-1 flex justify-between">
          <span className="text-ink-faint">Condition</span>
          <span className="font-mono">
            {Math.round(building.health)} / {building.maxHealth}
          </span>
        </div>
        <Bar
          value={health}
          tone={health >= 0.5 ? 'bg-moss' : health >= 0.25 ? 'bg-ember' : 'bg-danger'}
        />
        {health < gameData.construction.fullOutputHealth && level?.production ? (
          <div className="mt-1 text-danger">Damaged: producing at reduced rate.</div>
        ) : null}
      </div>

      {slots > 0 ? (
        <div className="mt-3" data-testid="building-workers">
          <div className="flex items-center justify-between">
            <span className="text-ink-faint" title="Workers employed / jobs">
              Workers
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Want one worker fewer"
                disabled={building.workerTarget === 0}
                onClick={() => actions.setWorkers(building.id, building.workerTarget - 1)}
                className="h-6 w-6 rounded border border-edge hover:border-ember/60 disabled:opacity-40"
              >
                −
              </button>
              <span className="w-10 text-center font-mono" data-testid="building-worker-count">
                {building.workers} / {slots}
              </span>
              <button
                type="button"
                aria-label="Want one worker more"
                disabled={building.workerTarget >= slots}
                onClick={() => actions.setWorkers(building.id, building.workerTarget + 1)}
                className="h-6 w-6 rounded border border-edge hover:border-ember/60 disabled:opacity-40"
              >
                +
              </button>
            </div>
          </div>
          <div className="mt-0.5 text-ink-faint" data-testid="building-worker-target">
            {building.workerTarget < slots ? `${building.workerTarget} wanted` : 'All jobs wanted'}
            {building.workers < building.workerTarget ? ' · nobody free to hire' : ''}
          </div>
          {people(staff, 'building-worker-names')}
        </div>
      ) : null}

      {level?.production?.type === 'care' ? (
        <div className="mt-3" data-testid="building-patients">
          <div className="flex justify-between">
            <span className="text-ink-faint">Patients</span>
            <span className="font-mono">
              {patients.length} / {level.production.patients}
            </span>
          </div>
          <div className="mt-0.5 text-ink-faint">
            {building.workers === 0
              ? 'No healer: nobody can be taken in.'
              : (economy?.stock.medicine ?? 0) > 0
                ? `Medicine in store: ${formatAmount(economy?.stock.medicine ?? 0)}`
                : "No medicine: the sick suffer less here but heal no faster. Build an herbalist's hut."}
          </div>
          {people(patients, 'building-patient-names')}
        </div>
      ) : null}

      {building.autoRelocate !== undefined && building.level > 0 ? (
        <div className="mt-3 border-t border-edge pt-2" data-testid="building-relocate">
          <label className="flex cursor-pointer items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5 accent-ember"
              checked={building.autoRelocate}
              onChange={(e) => actions.setAutoRelocate(building.id, e.target.checked)}
              data-testid="building-auto-relocate"
            />
            <span>
              Move when resources run out
              <span className="block text-ink-faint">
                At midnight, rebuilds at the best spot near the camp (pays the cost, refunds half of
                this one).
              </span>
            </span>
          </label>
          {building.status === 'exhausted' && !building.construction ? (
            <Button
              variant="primary"
              className="mt-2 w-full justify-center"
              onClick={() => actions.relocate(building.id)}
              data-testid="building-relocate-now"
            >
              Move now
            </Button>
          ) : null}
        </div>
      ) : null}

      {building.farm ? (
        <div className="mt-3 border-t border-edge pt-2" data-testid="building-farm">
          <div className="flex items-center justify-between">
            <span className="text-ink-faint">Crop</span>
            <div className="flex gap-1">
              {Object.values(gameData.crops).map((crop) => {
                const chosen = building.farm?.crop === crop.id;
                const locked =
                  !chosen &&
                  (building.farm?.stage === 'growing' || building.farm?.stage === 'ripe');
                return (
                  <button
                    key={crop.id}
                    type="button"
                    aria-pressed={chosen}
                    disabled={locked}
                    title={locked ? 'Wait until this crop is harvested.' : crop.description}
                    onClick={() => !chosen && actions.setCrop(building.id, crop.id)}
                    className={`rounded border px-2 py-0.5 disabled:opacity-40 ${
                      chosen ? 'border-ember text-ember' : 'border-edge hover:border-ember/60'
                    }`}
                  >
                    {crop.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span data-testid="building-farm-stage">{FARM_STAGE_LABELS[building.farm.stage]}</span>
            {building.farm.stage !== 'fallow' ? (
              <span className="font-mono text-ink-muted">
                {Math.floor(building.farm.progress / 10)}%
              </span>
            ) : null}
          </div>
          {building.farm.stage !== 'fallow' ? (
            <div className="mt-1">
              <Bar
                value={building.farm.progress / 1000}
                tone={building.farm.stage === 'growing' ? 'bg-moss' : 'bg-ember'}
              />
            </div>
          ) : null}
          <ul className="mt-1.5 space-y-0.5 text-ink-muted">
            {farmLines(gameData, building.farm).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {building.herd && level?.production?.type === 'husbandry' ? (
        <div className="mt-3 border-t border-edge pt-2" data-testid="building-herd">
          <div className="flex items-center justify-between">
            <span className="text-ink-faint">{level.production.animal}</span>
            <span className="font-mono" data-testid="building-herd-count">
              {building.herd.animals} / {level.production.capacity}
            </span>
          </div>
          <ul className="mt-1 space-y-0.5 text-ink-muted">
            <li className={building.herd.hungry ? 'text-danger' : ''}>
              {building.herd.hungry ? 'Hungry: no feed in storage' : 'Fed'}
            </li>
            <li>Care yesterday: {Math.round(building.herd.cared / 10)}%</li>
          </ul>
        </div>
      ) : null}

      {level ? (
        <ul className="mt-3 space-y-0.5 border-t border-edge pt-2 text-ink-muted">
          {describeLevel(gameData, level).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 border-t border-edge pt-2 text-ink-muted">{def.description}</p>
      )}

      {def.buildable ? (
        <div className="mt-3 flex flex-col gap-1.5 border-t border-edge pt-3">
          {next && !construction ? (
            <button
              type="button"
              disabled={!canUpgrade}
              onClick={() => actions.upgrade(building.id)}
              title={describeLevel(gameData, next).join('\n')}
              className="rounded-lg border border-edge-strong px-3 py-1.5 text-left hover:border-ember/60 disabled:cursor-not-allowed disabled:text-ink-faint"
              data-testid="building-upgrade"
            >
              <div className="font-medium">Upgrade to {next.name}</div>
              <div
                className={`font-mono text-[11px] ${upgradeCost.every((c) => c.affordable) ? 'text-ink-muted' : 'text-danger'}`}
              >
                {formatCost(upgradeCost)} · {next.buildHours} builder-h
              </div>
            </button>
          ) : null}
          {confirming ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-muted">
                {construction && building.level === 0
                  ? 'Cancel and refund everything?'
                  : `Demolish? Refunds ${Math.round(gameData.construction.demolitionRefund * 100)}% of its cost${construction ? ' and the unfinished upgrade in full' : ''}.`}
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => actions.demolish(building.id)}
                  className="rounded bg-danger/80 px-2 py-1 font-semibold text-night"
                  data-testid="building-demolish-confirm"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded px-2 py-1 text-ink-muted hover:bg-white/5"
                >
                  No
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="rounded-lg px-3 py-1.5 text-left text-danger hover:bg-danger/10"
              data-testid="building-demolish"
            >
              {construction && building.level === 0 ? 'Cancel construction' : 'Demolish'}
            </button>
          )}
        </div>
      ) : null}
    </aside>
  );
}
