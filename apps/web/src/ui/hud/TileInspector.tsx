import { gameData } from '@frontier/game-data';
import { territoryOf } from '@frontier/simulation';
import { useWorld } from '../../state/worldStore';
import { describeTile, poiAt } from './tileInfo';
import { siteStatus } from './siteModel';

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-0.5">
      <dt className="text-ink-faint">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

/** Details of the tile the player clicked. */
export function TileInspector({ onClose }: { onClose: () => void }) {
  const world = useWorld((s) => s.world);
  const selected = useWorld((s) => s.selected);
  const sites = useWorld((s) => s.sites);
  const buildings = useWorld((s) => s.buildings);
  // Re-read when the fog lifts: the tile may have just been explored.
  const unexplored = useWorld((s) =>
    s.selected !== null && s.explored ? s.explored[s.selected] !== 1 : false,
  );
  if (!world || selected === null) return null;
  const info = describeTile(world, gameData, selected);
  const sitePoi = poiAt(world, selected % world.size, Math.floor(selected / world.size));
  const site = sitePoi ? siteStatus(gameData, sitePoi, sites) : null;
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
        {info.node ? (
          <Row
            label={info.node.name}
            value={`${info.node.amount} ${info.node.resource.toLowerCase()}`}
          />
        ) : null}
      </dl>
      {info.poi ? (
        <div
          className={`mt-3 border-t border-edge pt-2 ${info.poi.dangerous ? 'text-danger' : ''}`}
        >
          <div className="font-medium">{info.poi.name}</div>
          <p className="mt-0.5 leading-relaxed text-ink-muted">{info.poi.description}</p>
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
