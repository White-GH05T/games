import { AGE_IDS, gameData, type BuildingId } from '@frontier/game-data';
import { useHud } from '../../state/hudStore';
import { useWorld } from '../../state/worldStore';
import { formatAmount } from './economyModel';
import { useMemo } from 'react';
import { CATEGORY_LABELS, buildMenu, costLines, countByType, describeLevel } from './buildingModel';

const GROUPS = buildMenu(gameData);

/** Buildings the player can order, with what each costs and does. Opens with B. */
export function BuildMenu({ onChoose }: { onChoose: (type: BuildingId) => void }) {
  const open = useWorld((s) => s.buildMenuOpen);
  const toggle = useWorld((s) => s.toggleBuildMenu);
  const placing = useWorld((s) => s.placement?.type ?? null);
  const age = useWorld((s) => s.age);
  const economy = useHud((s) => s.economy);
  const difficulty = useHud((s) => s.difficulty);
  const buildings = useWorld((s) => s.buildings);
  const counts = useMemo(() => countByType(buildings), [buildings]);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center gap-2 px-3">
      {open && difficulty ? (
        <section
          className="panel pointer-events-auto max-h-[min(26rem,calc(100vh-14rem))] w-[min(46rem,100%)] overflow-y-auto p-3"
          aria-label="Build menu"
          data-testid="build-menu"
        >
          {GROUPS.map(({ category, buildings }) => (
            <div key={category} className="mb-2 last:mb-0">
              <h3 className="mb-1 text-[11px] tracking-wide text-ink-faint uppercase">
                {CATEGORY_LABELS[category]}
              </h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-1.5">
                {buildings.map((def) => {
                  const level = def.levels[0];
                  const cost = costLines(gameData, def, 1, difficulty, economy);
                  const affordable = cost.every((c) => c.affordable);
                  const locked = AGE_IDS.indexOf(def.unlockedInAge) > AGE_IDS.indexOf(age);
                  const count = counts.get(def.id);
                  return (
                    <button
                      key={def.id}
                      type="button"
                      disabled={locked}
                      onClick={() => onChoose(def.id)}
                      aria-pressed={placing === def.id}
                      title={[
                        def.description,
                        ...(level ? describeLevel(gameData, level) : []),
                      ].join('\n')}
                      data-testid={`build-${def.id}`}
                      className={`rounded-lg border p-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        placing === def.id
                          ? 'border-ember bg-ember/10'
                          : 'border-edge hover:border-ember/60 hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="flex items-baseline gap-1.5">
                          <span className="font-medium text-ink">{def.name}</span>
                          {count ? (
                            <span
                              className="rounded-full bg-ember/20 px-1.5 font-mono text-[10px] text-ember"
                              title={[
                                `${count.built} built`,
                                ...(count.underway > 0 ? [`${count.underway} being built`] : []),
                              ].join(', ')}
                              data-testid={`build-count-${def.id}`}
                            >
                              {count.built > 0 ? count.built : null}
                              {count.underway > 0 ? (
                                <span className="text-ink-muted">
                                  {count.built > 0 ? ' ' : ''}+{count.underway}
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[10px] text-ink-faint">
                          {def.footprint.width}×{def.footprint.depth}
                        </span>
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-ink-muted">{def.description}</div>
                      <div className="mt-1 flex flex-wrap gap-x-2 font-mono text-[11px]">
                        {cost.length === 0 ? (
                          <span className="text-ink-muted">Free</span>
                        ) : (
                          cost.map((c) => (
                            <span
                              key={c.resource}
                              className={c.affordable ? 'text-ink' : 'text-danger'}
                            >
                              {formatAmount(c.amount)} {c.name.toLowerCase()}
                            </span>
                          ))
                        )}
                        {level ? (
                          <span className="text-ink-faint">· {level.buildHours} builder-h</span>
                        ) : null}
                      </div>
                      {locked ? (
                        <div className="mt-1 text-[10px] text-ink-faint">Needs a later age</div>
                      ) : !affordable ? (
                        <div className="mt-1 text-[10px] text-danger">Not enough materials</div>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      ) : null}
      <button
        type="button"
        onClick={() => toggle()}
        aria-expanded={open}
        title="Build (B)"
        data-testid="build-button"
        className={`panel pointer-events-auto px-5 py-2 text-sm font-semibold ${
          open ? 'text-ember' : 'text-ink hover:text-ember'
        }`}
      >
        Build
      </button>
    </div>
  );
}
