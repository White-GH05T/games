import { AGE_IDS, gameData, type BuildingId } from '@frontier/game-data';
import { useHud } from '../../state/hudStore';
import { useWorld } from '../../state/worldStore';
import { formatAmount } from './economyModel';
import { useMemo, useState } from 'react';
import { CATEGORY_LABELS, buildMenu, costLines, countByType, describeLevel } from './buildingModel';
import { BUILDING_ICONS, CATEGORY_ICONS } from './buildingIcons';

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
  const [tab, setTab] = useState(GROUPS[0]?.category);
  const group = GROUPS.find((g) => g.category === tab) ?? GROUPS[0];

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center gap-2 px-3">
      {open && difficulty ? (
        <section
          className="panel pointer-events-auto flex max-h-[min(26rem,calc(100vh-14rem))] w-[min(46rem,100%)] flex-col p-0"
          aria-label="Build menu"
          data-testid="build-menu"
        >
          <div
            role="tablist"
            aria-label="Building categories"
            className="flex flex-wrap gap-x-0.5 gap-y-1 border-b border-edge px-2 pt-2"
          >
            {GROUPS.map(({ category, buildings }) => {
              const built = buildings.reduce((n, def) => n + (counts.get(def.id)?.built ?? 0), 0);
              const active = category === group?.category;
              return (
                <button
                  key={category}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(category)}
                  data-testid={`build-tab-${category}`}
                  className={`-mb-px flex shrink-0 items-center gap-1 rounded-t-lg border border-b-0 px-2.5 py-1.5 text-xs transition-colors ${
                    active
                      ? 'border-edge bg-white/[0.06] text-ink'
                      : 'border-transparent text-ink-muted hover:text-ink'
                  }`}
                >
                  <span aria-hidden>{CATEGORY_ICONS[category]}</span>
                  {CATEGORY_LABELS[category]}
                  {built > 0 ? (
                    <span className="rounded-full bg-white/10 px-1.5 font-mono text-[10px]">
                      {built}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {group ? (
            <div key={group.category} role="tabpanel" className="overflow-y-auto p-3">
              <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-1.5">
                {group.buildings.map((def) => {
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
                          <span aria-hidden className="text-sm">
                            {BUILDING_ICONS[def.id]}
                          </span>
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
          ) : null}
        </section>
      ) : null}
      <button
        type="button"
        onClick={() => toggle()}
        aria-expanded={open}
        title="Build (B)"
        data-testid="build-button"
        className={`panel pointer-events-auto flex items-center gap-2 px-6 py-2.5 text-sm font-semibold tracking-wide ${
          open ? 'text-ember ring-1 ring-ember/50' : 'text-ink hover:text-ember'
        }`}
      >
        <span aria-hidden>🔨</span>
        Build
      </button>
    </div>
  );
}
