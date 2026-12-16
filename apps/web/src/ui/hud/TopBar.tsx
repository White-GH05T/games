import { gameData } from '@frontier/game-data';
import { SIM_SPEEDS, type SimSpeed } from '@frontier/shared';
import { temperatureAt } from '@frontier/simulation';
import { useHud } from '../../state/hudStore';

const pad = (n: number) => String(n).padStart(2, '0');

const seasonAccent: Record<string, string> = {
  spring: 'text-moss',
  summer: 'text-ember',
  autumn: 'text-danger',
  winter: 'text-frost',
};

export function TopBar(props: {
  onTogglePause: () => void;
  onSetSpeed: (speed: SimSpeed) => void;
  onOpenMenu: () => void;
  onSkipNight: () => void;
  onSetAutoSkip: (enabled: boolean) => void;
}) {
  const calendar = useHud((s) => s.calendar);
  const clock = useHud((s) => s.clock);
  const weather = useHud((s) => s.weather);
  if (!calendar || !clock) return null;
  const season = gameData.seasons[calendar.seasonIndex];
  const kind = weather ? gameData.weather.kinds[weather.kind] : null;
  const temperature = weather
    ? Math.round(temperatureAt(calendar.tick, weather.kind, gameData))
    : null;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-between gap-2 p-3">
      <div
        className="panel pointer-events-auto flex items-center gap-4 px-4 py-2"
        data-testid="calendar"
      >
        <div className="text-sm">
          <span className={`font-display text-base ${seasonAccent[calendar.season] ?? ''}`}>
            {season?.name}
          </span>
          <span className="text-ink-muted">
            {' '}
            · Day {calendar.dayOfSeason} · Year {calendar.year}
          </span>
        </div>
        <div className="font-mono text-sm tabular-nums" data-testid="clock">
          {pad(calendar.hour)}:{pad(calendar.minute)}
        </div>
        <span className="text-xs text-ink-faint">{calendar.isDaylight ? 'Day' : 'Night'}</span>
        {clock.skipping ? (
          <span className="text-xs font-semibold text-frost" data-testid="skipping-night">
            Skipping to sunrise…
          </span>
        ) : !calendar.isDaylight ? (
          <button
            type="button"
            onClick={props.onSkipNight}
            title={`Fast-forward to sunrise at ${season?.sunriseHour ?? ''}:00 (N). Pausing stops it.`}
            data-testid="skip-night"
            className="rounded-md border border-frost/40 px-2 py-0.5 text-xs text-frost hover:bg-frost/10"
          >
            Skip night
          </button>
        ) : null}
        {!calendar.isDaylight || clock.autoSkip ? (
          <label
            className="flex cursor-pointer items-center gap-1 text-xs text-frost"
            title="Skip every night automatically, from sunset to sunrise. Pausing stops the night's skip."
          >
            <input
              type="checkbox"
              className="accent-frost"
              checked={clock.autoSkip}
              onChange={(e) => props.onSetAutoSkip(e.target.checked)}
              data-testid="auto-skip-night"
            />
            Every night
          </label>
        ) : null}
        {kind && temperature !== null ? (
          <span
            className={`text-xs ${kind.warn ? 'text-danger' : 'text-ink-muted'}`}
            title={`${kind.description} Homes need heating at night below ${gameData.economy.heating.comfortC} °C; below ${gameData.economy.heating.exposureC} °C anyone outdoors suffers.`}
            data-testid="weather"
          >
            {kind.name} · <span className="font-mono tabular-nums">{temperature} °C</span>
          </span>
        ) : null}
      </div>

      <div className="flex items-start gap-2">
        <div
          className="panel pointer-events-auto flex items-center gap-1 p-1"
          role="group"
          aria-label="Game speed"
        >
          <button
            type="button"
            onClick={props.onTogglePause}
            aria-pressed={clock.paused}
            title="Pause / resume (Space)"
            data-testid="pause-button"
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              clock.paused
                ? 'bg-danger/80 text-night'
                : 'text-ink-muted hover:bg-white/5 hover:text-ink'
            }`}
          >
            {clock.paused ? 'Paused' : 'Pause'}
          </button>
          {SIM_SPEEDS.map((speed, i) => {
            const active = !clock.paused && clock.speed === speed;
            return (
              <button
                key={speed}
                type="button"
                onClick={() => props.onSetSpeed(speed)}
                aria-pressed={active}
                title={`Speed ${speed}× (${i + 1})`}
                className={`rounded-md px-3 py-1.5 font-mono text-xs ${
                  active
                    ? 'bg-ember text-night font-semibold'
                    : 'text-ink-muted hover:bg-white/5 hover:text-ink'
                }`}
              >
                {speed}×
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={props.onOpenMenu}
          title="Menu (Esc)"
          className="panel pointer-events-auto px-3 py-2 text-xs text-ink-muted hover:text-ink"
        >
          Menu
        </button>
      </div>
    </div>
  );
}
