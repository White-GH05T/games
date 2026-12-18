import { useState } from 'react';
import { gameData, type BuildingId } from '@frontier/game-data';
import { territoryOf } from '@frontier/simulation';
import { useWorld } from '../../state/worldStore';
import { describeTile, poiAt } from './tileInfo';
import { siteStatus } from './siteModel';
import { lairStatus } from './combatModel';
import { resourceCard, type ResourceCard } from './resourceModel';

/** A resource node on the tile: how much is left and how to collect it. */
function ResourceSection({
  card,
  onBuildNear,
}: {
  card: ResourceCard;
  onBuildNear(type: BuildingId): void;
}) {
  const share = card.initial > 0 ? Math.min(1, card.remaining / card.initial) : 0;
  const button =
    'rounded border border-edge px-2 py-1 text-left text-ink hover:border-ember/60 disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div className="mt-3 border-t border-edge pt-2" data-testid="tile-resource">
      <div className="flex items-baseline justify-between gap-2">
        <div className="font-medium">{card.name}</div>
        <div className="font-mono text-ink" data-testid="tile-resource-amount">
          {card.remaining} / {card.initial} {card.resourceName.toLowerCase()}
        </div>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded bg-edge" aria-hidden="true">
        <div
          className={share > 0.25 ? 'h-full bg-moss' : 'h-full bg-ember'}
          style={{ width: `${Math.round(share * 100)}%` }}
        />
      </div>
      <p className="mt-1 text-ink-faint">
        {card.remaining <= 0
          ? card.regrows
            ? 'Picked clean for now; it grows back.'
            : 'Used up.'
          : card.regrows
            ? 'Grows back after picking.'
            : 'Runs out once harvested.'}
      </p>
      {card.harvesters.length > 0 ? (
        <div className="mt-1.5" data-testid="tile-resource-harvesters">
          {card.harvesters.map((h) => (
            <div key={h.id} className="flex justify-between gap-2">
              <span className="text-moss">Gathered by {h.name}</span>
              <span className="font-mono text-ink-muted">
                {h.workers}/{h.workerTarget}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-1.5 text-ember">No one gathers this yet.</p>
      )}
      {card.gatherers.length > 0 ? (
        <div className="mt-1.5 flex flex-col gap-1">
          {card.gatherers.map((g) => (
            <button
              key={g.type}
              type="button"
              className={button}
              disabled={g.locked}
              onClick={() => onBuildNear(g.type)}
              data-testid={`tile-resource-build-${g.type}`}
            >
              {g.locked ? `${g.name} · needs a later age` : `Build a ${g.name} nearby`}
              <span className="block text-[10px] text-ink-faint">
                Gathers within {g.radius} tiles of it
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-0.5">
      <dt className="text-ink-faint">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

/** Choosing how many fighters to send, and sending them; or calling a party back. */
function LairControls({
  poi,
  partyId,
  onClear,
  onRecall,
}: {
  poi: number;
  partyId: number | null;
  onClear(poi: number, fighters: number): void;
  onRecall(assault: number): void;
}) {
  const max = gameData.combat.assault.maxParty;
  const [fighters, setFighters] = useState(4);
  const button =
    'rounded border border-edge px-2 py-1 text-ink hover:border-ember/60 disabled:opacity-40';
  if (partyId !== null) {
    return (
      <button
        type="button"
        className={`mt-1.5 ${button}`}
        onClick={() => onRecall(partyId)}
        data-testid="lair-recall"
      >
        Call them back
      </button>
    );
  }
  return (
    <div className="mt-1.5 flex items-center gap-1.5">
      <button
        type="button"
        className={button}
        aria-label="Fewer fighters"
        disabled={fighters <= 1}
        onClick={() => setFighters((f) => Math.max(1, f - 1))}
      >
        −
      </button>
      <span className="w-5 text-center font-mono text-ink" data-testid="lair-fighters">
        {fighters}
      </span>
      <button
        type="button"
        className={button}
        aria-label="More fighters"
        disabled={fighters >= max}
        onClick={() => setFighters((f) => Math.min(max, f + 1))}
      >
        +
      </button>
      <button
        type="button"
        className={`ml-1 flex-1 ${button}`}
        onClick={() => onClear(poi, fighters)}
        data-testid="lair-attack"
      >
        Send to clear it
      </button>
    </div>
  );
}

/** Details of the tile the player clicked. */
export function TileInspector({
  onClose,
  onClearThreat = () => {},
  onRecallAssault = () => {},
  onBuildNear = () => {},
}: {
  onClose: () => void;
  onClearThreat?(poi: number, fighters: number): void;
  onRecallAssault?(assault: number): void;
  /** Starts placing a building of this type (to gather the selected resource). */
  onBuildNear?(type: BuildingId): void;
}) {
  const world = useWorld((s) => s.world);
  const selected = useWorld((s) => s.selected);
  const sites = useWorld((s) => s.sites);
  const buildings = useWorld((s) => s.buildings);
  const assaults = useWorld((s) => s.assaults);
  const cleared = useWorld((s) => s.cleared);
  const nodes = useWorld((s) => s.nodes);
  const age = useWorld((s) => s.age);
  // Re-read when the fog lifts: the tile may have just been explored.
  const unexplored = useWorld((s) =>
    s.selected !== null && s.explored ? s.explored[s.selected] !== 1 : false,
  );
  if (!world || selected === null) return null;
  const info = describeTile(world, gameData, selected);
  const sitePoi = poiAt(world, selected % world.size, Math.floor(selected / world.size));
  const site = sitePoi ? siteStatus(gameData, sitePoi, sites) : null;
  const lair = sitePoi ? lairStatus(gameData, sitePoi, assaults, cleared) : null;
  const resource = resourceCard(world, gameData, buildings, nodes, age, selected);
  const claimed = territoryOf(world, gameData, buildings).mask[selected] === 1;
  if (unexplored) {
    return (
      <aside
        className="panel pointer-events-auto absolute right-3 bottom-3 w-64 p-4 text-xs"
        aria-label="Tile details"
        data-testid="tile-inspector"
      >
        <div className="mb-2 flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg leading-tight">Unexplored land</h2>
            <div className="text-ink-faint">
              Tile {info.x}, {info.z}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-1.5 text-base text-ink-muted hover:text-ink"
            aria-label="Close tile details"
          >
            ×
          </button>
        </div>
        <p className="leading-relaxed text-ink-muted" data-testid="tile-unexplored">
          No one has been here yet. Select a survivor and send them scouting to find out what lies
          here.
        </p>
      </aside>
    );
  }

  return (
    <aside
      className="panel pointer-events-auto absolute right-3 bottom-3 w-64 p-4 text-xs"
      aria-label="Tile details"
      data-testid="tile-inspector"
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg leading-tight">{info.biomeName}</h2>
          <div className="text-ink-faint">
            Tile {info.x}, {info.z}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded px-1.5 text-base text-ink-muted hover:text-ink"
          aria-label="Close tile details"
        >
          ×
        </button>
      </div>
      <dl>
        {info.water ? (
          <Row label="Water" value="Fresh water source" />
        ) : (
          <>
            <Row label="Elevation" value={`${info.elevation.toFixed(1)} m`} />
            <Row label="Fertility" value={`${info.fertility} / 100`} />
            <Row label="Moisture" value={`${info.moisture}%`} />
          </>
        )}
        <Row label="Climate" value={info.climate} />
        <Row
          label="Buildable"
          value={
            info.buildable ? (
              <span className="text-moss">Yes</span>
            ) : (
              <span className="text-ink-muted">No · {info.blockedBy}</span>
            )
          }
        />
        <Row
          label="Territory"
          value={
            <span data-testid="tile-territory">
              {claimed ? (
                <span className="text-moss">Yours</span>
              ) : (
                <span className="text-ink-muted">Not claimed · build an outpost near it</span>
              )}
            </span>
          }
        />
      </dl>
      {resource ? <ResourceSection card={resource} onBuildNear={onBuildNear} /> : null}
      {info.poi ? (
        <div
          className={`mt-3 border-t border-edge pt-2 ${info.poi.dangerous ? 'text-danger' : ''}`}
        >
          <div className="font-medium">{info.poi.name}</div>
          <p className="mt-0.5 leading-relaxed text-ink-muted">{info.poi.description}</p>
          {lair && sitePoi ? (
            <div className="mt-1.5" data-testid="lair-status">
              <div className={lair.cleared ? 'text-moss' : 'text-ember'}>{lair.text}</div>
              {lair.cleared ? null : (
                <>
                  {lair.assault ? null : (
                    <p className="mt-0.5 text-ink-faint">
                      Guards and the most practised go first, with whatever arms the stores hold.
                      The {lair.foes} will fight back.
                    </p>
                  )}
                  <LairControls
                    poi={sitePoi.id}
                    partyId={lair.assault?.id ?? null}
                    onClear={onClearThreat}
                    onRecall={onRecallAssault}
                  />
                </>
              )}
            </div>
          ) : null}
          {site ? (
            <div className="mt-1.5" data-testid="site-status">
              <div className={site.finding ? 'text-ink' : 'text-ember'}>{site.text}</div>
              {site.finding ? (
                <p className="mt-0.5 text-ink-muted">
                  {site.finding.name}: {site.finding.description}
                </p>
              ) : (
                <p className="mt-0.5 text-ink-faint">
                  Select a survivor, choose Send scouting… and click here to have them search it.
                </p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}
