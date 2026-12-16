import type { GameData, SeasonDef, WeatherId, WeatherKindDef } from '@frontier/game-data';
import { calendarAt } from '../calendar.js';
import type { Rng } from '../rng.js';

/** The current spell of weather. `until` is secret: clients are never told when it ends. */
export interface WeatherState {
  kind: WeatherId;
  /** Tick the spell began. */
  since: number;
  /** Tick at which the next spell is drawn. */
  until: number;
}

/** What clients see of the weather. */
export interface WeatherView {
  readonly kind: WeatherId;
  readonly since: number;
}

export const weatherView = (w: WeatherState): WeatherView => ({ kind: w.kind, since: w.since });

export const weatherKind = (w: { kind: WeatherId }, data: GameData): WeatherKindDef =>
  data.weather.kinds[w.kind];

/** Ticks in a spell of `hours` hours. */
const ticksFor = (hours: number, data: GameData): number =>
  (hours * 3600) / data.timing.gameSecondsPerTick;

/** A spell of `kind` starting at `tick`, with a length drawn from the kind's range. */
export function startSpell(kind: WeatherId, tick: number, rng: Rng, data: GameData): WeatherState {
  const { min, max } = data.weather.kinds[kind].hours;
  return { kind, since: tick, until: tick + ticksFor(rng.int(min, max + 1), data) };
}

/** Draws the next weather from the season's weights (in data order, so draws are stable). */
export function drawWeather(season: SeasonDef, rng: Rng, data: GameData): WeatherId {
  const weights = data.weather.seasons[season.id];
  let total = 0;
  for (const weight of Object.values(weights)) total += weight;
  let roll = rng.next() * total;
  let last: WeatherId = data.weather.start;
  for (const [kind, weight] of Object.entries(weights) as [WeatherId, number][]) {
    last = kind;
    roll -= weight;
    if (roll < 0) return kind;
  }
  return last;
}

/**
 * How far below the day's warmest temperature an hour is, from 0 (warmest hour) to 1
 * (coldest hour), falling linearly in between. Only exactly-rounded arithmetic, so every
 * engine agrees.
 */
export function coolingAt(hour: number, data: GameData): number {
  const { coldestHour: cold, warmestHour: warm } = data.weather;
  if (hour >= cold && hour <= warm) return (warm - hour) / (warm - cold);
  const sinceWarm = hour > warm ? hour - warm : hour + 24 - warm;
  return sinceWarm / (cold + 24 - warm);
}

/** Air temperature in °C at a tick under the given weather. */
export function temperatureAt(tick: number, kind: WeatherId, data: GameData): number {
  const calendar = calendarAt(tick, data);
  const season = data.seasons[calendar.seasonIndex] as SeasonDef;
  const hour = calendar.secondOfDay / 3600;
  return (
    season.baseTemperatureC +
    data.weather.kinds[kind].temperatureC -
    data.weather.dailySwingC * coolingAt(hour, data)
  );
}

/** Fuel the settlement burns in an hour at a temperature (before difficulty modifiers). */
export function heatingFuelPerHour(temperatureC: number, data: GameData): number {
  const { comfortC, fuelPerDegreeHour } = data.economy.heating;
  return Math.max(0, comfortC - temperatureC) * fuelPerDegreeHour;
}

/**
 * Fuel a typical night of a season needs under steady weather: every hour from sunset to
 * sunrise, at that hour's temperature. Used for outlooks, not by the simulation.
 */
export function nightFuel(season: SeasonDef, kind: WeatherId, data: GameData): number {
  let fuel = 0;
  for (let hour = 0; hour < 24; hour++) {
    if (hour >= season.sunriseHour && hour < season.sunsetHour) continue;
    const t =
      season.baseTemperatureC +
      data.weather.kinds[kind].temperatureC -
      data.weather.dailySwingC * coolingAt(hour, data);
    fuel += heatingFuelPerHour(t, data);
  }
  return fuel;
}
