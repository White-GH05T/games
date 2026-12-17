import { gameData } from '@frontier/game-data';
import { useWorld } from '../../state/worldStore';
import {
  TASK_LABELS,
  conditionInfo,
  describeTask,
  needLines,
  skillLines,
  workSpeed,
  type Tone,
} from './survivorModel';

export interface SurvivorActions {
  close(): void;
  /** Shows a building (the survivor's job, site or home). */
  showBuilding(id: number): void;
  /** Lets the player pick a spot on the map to send the survivor scouting. */
  scout(id: number): void;
  recall(id: number): void;
}

const barTone: Record<Tone, string> = {
  good: 'bg-moss',
  neutral: 'bg-ink-muted',
  warning: 'bg-ember',
  danger: 'bg-danger',
};
const textTone: Record<Tone, string> = {
  good: 'text-ink',
  neutral: 'text-ink',
  warning: 'text-ember',
  danger: 'text-danger',
};

/** Everything about the selected survivor: needs, trade, skills, job and home. */
export function SurvivorPanel({ actions }: { actions: SurvivorActions }) {
  const survivor = useWorld((s) => s.survivors.find((v) => v.id === s.selectedSurvivor));
  const buildings = useWorld((s) => s.buildings);
  const world = useWorld((s) => s.world);
  const assaults = useWorld((s) => s.assaults);
  if (!survivor) return null;

  const profession = gameData.professions[survivor.profession];
  const condition = conditionInfo(gameData, survivor);
  const name = (id: number | null) => {
    const b = id === null ? undefined : buildings.find((o) => o.id === id);
    return b ? gameData.buildings[b.type].name : null;
  };
  const places = [
    { label: 'Job', id: survivor.job },
    { label: 'Building', id: survivor.site },
    { label: 'Home', id: survivor.home },
    { label: 'Patient at', id: survivor.patientAt },
  ].filter((p) => p.id !== null);

  return (
    <aside
      className="panel pointer-events-auto absolute right-3 bottom-3 max-h-[calc(100%-8rem)] w-72 overflow-y-auto p-4 text-xs"
      aria-label="Survivor details"
      data-testid="survivor-panel"
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg leading-tight" data-testid="survivor-name">
            {survivor.name}
          </h2>
          <div className="text-ink-faint">
            <span
              className="mr-1 inline-block h-2 w-2 rounded-full align-middle"
              style={{ backgroundColor: profession.color }}
            />
            <span data-testid="survivor-profession">{profession.name}</span> · age {survivor.age}
          </div>
        </div>
        <button
          type="button"
          onClick={actions.close}
          className="rounded px-1.5 text-base text-ink-muted hover:text-ink"
          aria-label="Close survivor details"
        >
          ×
        </button>
      </div>

      <div className="font-medium" data-testid="survivor-task" title={TASK_LABELS[survivor.task]}>
        {describeTask(
          gameData,
          buildings,
          survivor,
          world,
          assaults.find((p) => p.members.includes(survivor.id))?.poi ?? null,
        )}
      </div>
      <div className="text-ink-faint">Works at {workSpeed(survivor)}% speed</div>
      <div className="mt-2">
        {survivor.scout || survivor.search !== null ? (
          <button
            type="button"
            onClick={() => actions.recall(survivor.id)}
            className="rounded border border-edge px-2 py-1 text-ink hover:border-ember/60"
            data-testid="survivor-recall"
          >
            Call back
          </button>
        ) : (
          <button
            type="button"
            onClick={() => actions.scout(survivor.id)}
            disabled={survivor.patientAt !== null || survivor.condition !== null}
            title="Send them to explore the land around a spot you pick. They stop work until they get there, camping out at night."
            className="rounded border border-edge px-2 py-1 text-ink hover:border-ember/60 disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="survivor-scout"
          >
            Send scouting…
          </button>
        )}
      </div>

      {condition ? (
        <div
          className="mt-2 rounded border border-edge bg-white/5 p-2"
          data-testid="survivor-condition"
        >
          <div className="flex justify-between">
            <span className={`font-medium ${textTone[condition.tone]}`}>{condition.name}</span>
            <span className="text-ink-faint">
              about {condition.daysLeft < 1 ? 'a day' : `${Math.ceil(condition.daysLeft)} days`}{' '}
              left
            </span>
          </div>
          <p className="text-ink-faint">{condition.description}</p>
          <p className="mt-0.5">{condition.advice}</p>
        </div>
      ) : null}

      <ul className="mt-3 space-y-1.5" data-testid="survivor-needs">
        {needLines(survivor).map((line) => (
          <li key={line.key}>
            <div className="mb-0.5 flex justify-between">
              <span className="text-ink-faint">{line.label}</span>
              <span className={`font-mono tabular-nums ${textTone[line.tone]}`}>{line.value}</span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full ${barTone[line.tone]}`}
                style={{ width: `${Math.round(line.fill * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>

      {places.length > 0 ? (
        <ul className="mt-3 space-y-0.5 border-t border-edge pt-2">
          {places.map((p) => (
            <li key={p.label} className="flex justify-between">
              <span className="text-ink-faint">{p.label}</span>
              <button
                type="button"
                className="text-ink hover:text-ember"
                onClick={() => actions.showBuilding(p.id as number)}
              >
                {name(p.id) ?? '—'}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {survivor.home === null ? (
        <p className="mt-2 text-ember">No bed: sleeps rough and rests poorly. Build shelters.</p>
      ) : null}

      <div className="mt-3 border-t border-edge pt-2" data-testid="survivor-skills">
        <div className="mb-1 text-ink-faint">Skills</div>
        <ul className="space-y-1">
          {skillLines(gameData, survivor).map((skill) => (
            <li key={skill.skill} title={`${skill.hours.toFixed(1)} hours of practice`}>
              <div className="flex justify-between">
                <span>{skill.name}</span>
                <span className="font-mono text-ink-muted">level {skill.level}</span>
              </div>
              <div className="h-0.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-ember/70"
                  style={{ width: `${Math.round(skill.progress * 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
