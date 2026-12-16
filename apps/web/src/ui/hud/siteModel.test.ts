import { gameData } from '@frontier/game-data';
import { Simulation, type SurvivorView } from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import { describeTask } from './survivorModel';
import { searchableSiteAt, searchNotice, siteStatus } from './siteModel';

const sim = new Simulation({ seed: 'ruins', difficulty: 'normal', worldSize: 'small' });
const world = sim.world;
const ruin = world.pois.find((p) => p.kind === 'ruins')!;
const den = world.pois.find((p) => p.kind === 'wolfDen')!;
const all = new Uint8Array(world.size * world.size).fill(1);
const tileOf = (p: { x: number; z: number }) => p.z * world.size + p.x;

describe('site model', () => {
  it('says where a search stands', () => {
    expect(siteStatus(gameData, den, [])).toBeNull();
    expect(siteStatus(gameData, ruin, [])).toMatchObject({
      searchable: true,
      text: 'Not yet searched: about 20 hours of work for one person',
    });
    expect(siteStatus(gameData, ruin, [{ poi: ruin.id, progress: 425, finding: null }])?.text).toBe(
      'Being searched: 42% done',
    );
    expect(
      siteStatus(gameData, ruin, [{ poi: ruin.id, progress: 1000, finding: 'toolChest' }]),
    ).toEqual({
      searchable: false,
      text: 'Searched',
      finding: {
        name: "A toolmaker's chest",
        description: 'Tools wrapped in oiled cloth, and bar iron beneath them.',
      },
    });
  });

  it('turns a click on a found, unsearched ruin into a search', () => {
    expect(searchableSiteAt(world, gameData, tileOf(ruin), all, [])).toBe(ruin);
    expect(searchableSiteAt(world, gameData, tileOf({ x: ruin.x + 1, z: ruin.z }), all, [])).toBe(
      ruin,
    );
    const fog = new Uint8Array(world.size * world.size);
    expect(searchableSiteAt(world, gameData, tileOf(ruin), fog, [])).toBeNull();
    const searched = [{ poi: ruin.id, progress: 1000, finding: 'nothing' }];
    expect(searchableSiteAt(world, gameData, tileOf(ruin), all, searched)).toBeNull();
    expect(searchableSiteAt(world, gameData, tileOf(den), all, [])).toBeNull();
  });

  it('announces what was found', () => {
    const base = { kind: 'ruins' as const, names: ['Ada'], goods: {}, joined: [], revealed: [] };
    expect(
      searchNotice(gameData, { ...base, finding: 'salvage', goods: { wood: 20_000 } }),
    ).toEqual({
      tone: 'highlight',
      title: 'Salvage found',
      body: 'Sound timber and dressed stone from the fallen houses. Brought back 20 wood.',
    });
    expect(searchNotice(gameData, { ...base, finding: 'strangers', joined: ['Ivo'] }).body).toBe(
      'Wary at first, they agree to come back to the settlement. Ivo has joined the settlement.',
    );
    expect(searchNotice(gameData, { ...base, finding: 'oldMap', revealed: [3, 4] }).body).toContain(
      'It shows 2 other places on the map.',
    );
    expect(searchNotice(gameData, { ...base, finding: 'nothing' })).toMatchObject({
      tone: 'info',
      title: 'The abandoned settlement held nothing',
    });
  });

  it('describes searchers', () => {
    const s: SurvivorView = { ...sim.survivors()[0]!, task: 'searching', search: ruin.id };
    expect(describeTask(gameData, [], s, world)).toBe('Searching the abandoned settlement');
    const going: SurvivorView = {
      ...s,
      task: 'scouting',
      search: null,
      scout: { x: ruin.x, z: ruin.z, poi: ruin.id },
    };
    expect(describeTask(gameData, [], going, world)).toBe(
      'On the way to search the abandoned settlement',
    );
    expect(describeTask(gameData, [], { ...s, task: 'sleeping' }, world)).toBe(
      'Camping out for the night',
    );
  });
});
