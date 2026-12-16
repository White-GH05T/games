import { gameData } from '@frontier/game-data';
import { Simulation, type ExpeditionView, type SurvivorView } from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import {
  candidates,
  dangerLabel,
  formatDays,
  haulText,
  leastDays,
  logText,
  phaseText,
  plannedDays,
  rationCheck,
  returnNotice,
  returnText,
  searchDaysFor,
  totalAway,
} from './expeditionModel';

const sim = new Simulation({ seed: 'hud', difficulty: 'normal', worldSize: 'small' });
const DAY = 24 * (3600 / gameData.timing.gameSecondsPerTick);
const town = gameData.expeditions.destinations.emptyTown;
const meadows = gameData.expeditions.destinations.riverMeadows;

const away = (o: Partial<ExpeditionView> = {}): ExpeditionView => ({
  id: 1,
  destination: 'emptyTown',
  members: [{ id: 1, name: 'Ada', profession: 'labourer', health: 90_000, condition: null }],
  lost: [],
  phase: 'outbound',
  departed: 0,
  stageEnd: 2 * DAY,
  expectedBack: 7 * DAY,
  rationDays: 7,
  haul: {},
  turnedBack: null,
  log: [],
  ...o,
});

describe('expedition model', () => {
  it('formats days in halves', () => {
    expect(formatDays(0.2)).toBe('half a day');
    expect(formatDays(1)).toBe('a day');
    expect(formatDays(1.5)).toBe('1½ days');
    expect(formatDays(3.1)).toBe('3 days');
  });

  it('works out rations and how long they allow searching', () => {
    expect(plannedDays(town)).toBe(7);
    expect(leastDays(town)).toBe(4);
    expect(searchDaysFor(town, 7)).toBe(3);
    expect(searchDaysFor(town, 5)).toBe(1);
    expect(searchDaysFor(town, 4)).toBe(0);
    expect(searchDaysFor(meadows, 12)).toBe(2);
    const economy = sim.economy();
    const fine = rationCheck(gameData, economy, 2, 4);
    expect(fine).toMatchObject({ water: 16_000, enoughFood: true, enoughWater: true });
    expect(rationCheck(gameData, economy, 5, 20).enoughWater).toBe(false);
  });

  it('rates danger', () => {
    expect(dangerLabel(meadows.danger).label).toBe('Safe');
    expect(dangerLabel(gameData.expeditions.destinations.farWoods.danger).label).toBe('Risky');
    expect(dangerLabel(town.danger).label).toBe('Dangerous');
  });

  it('puts the fit and skilled first', () => {
    const [a, b] = sim.survivors() as [SurvivorView, SurvivorView];
    const skilled = { ...a, experience: { ...a.experience, crafting: 500_000 } };
    const ill = { ...b, condition: { kind: 'fever' as const, left: 1000 } };
    const list = candidates(gameData, [ill, a, skilled], town);
    expect(list[0]?.survivor).toBe(skilled);
    expect(list[list.length - 1]).toMatchObject({ unfit: 'Ill' });
  });

  it('describes a party on its way', () => {
    expect(phaseText(gameData, away())).toBe('On the road to the empty town');
    expect(phaseText(gameData, away({ phase: 'searching' }))).toBe('Searching the empty town');
    expect(phaseText(gameData, away({ phase: 'returning', turnedBack: 'hurt' }))).toBe(
      'Turned back from the empty town',
    );
    expect(returnText(gameData, away(), 2 * DAY)).toBe('Back in about 5 days');
    expect(returnText(gameData, away(), 7 * DAY - 10)).toBe('Back within the day');
    expect(totalAway([away(), away({ id: 2 })])).toBe(2);
  });

  it('writes the log and the homecoming', () => {
    const entry = (
      kind: ExpeditionView['log'][number]['kind'],
      name: string | null,
      detail: string | null,
    ) => logText(gameData, { tick: 0, kind, name, detail });
    expect(entry('found', null, 'tools')).toBe('Found tools');
    expect(entry('illness', 'Ada', 'fever')).toBe('Ada fell ill with fever');
    expect(entry('turnedBack', null, 'supplies')).toBe('Turned back: rations running short');
    expect(entry('died', 'Bram', 'injury')).toBe('Bram died');
    expect(haulText(gameData, { tools: 3000, medicine: 1500 })).toBe('3 tools, 1.5 medicine');
    expect(haulText(gameData, {})).toBeNull();
    expect(
      returnNotice(gameData, {
        destination: 'emptyTown',
        outcome: 'losses',
        reason: null,
        names: ['Ada'],
        lost: ['Bram'],
        haul: {},
      }),
    ).toEqual({
      tone: 'warning',
      title: 'The party is back from the empty town',
      body: 'Bram did not come home. They came back empty-handed.',
    });
    expect(
      returnNotice(gameData, {
        destination: 'riverMeadows',
        outcome: 'success',
        reason: null,
        names: ['Ada'],
        lost: [],
        haul: { food: 12_000 },
      }).body,
    ).toBe('They brought back 12 forage.');
  });
});
