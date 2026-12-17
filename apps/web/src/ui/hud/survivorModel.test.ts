import { gameData } from '@frontier/game-data';
import { Simulation, type SurvivorView } from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import {
  compassDirection,
  conditionInfo,
  describeTask,
  needLines,
  populationSummary,
  skillLines,
  workSpeed,
} from './survivorModel';

const sim = new Simulation({ seed: 'hud', difficulty: 'normal', worldSize: 'small' });
const none = {
  construction: 0,
  woodcutting: 0,
  mining: 0,
  foraging: 0,
  fishing: 0,
  crafting: 0,
  farming: 0,
  herding: 0,
  medicine: 0,
  labour: 0,
  combat: 0,
};
const base: SurvivorView = { ...sim.survivors()[0]!, experience: none, home: 1 };
const with_ = (o: Partial<SurvivorView>): SurvivorView => ({ ...base, ...o });

describe('survivor model', () => {
  it('describes illness and injury, and counts the sick', () => {
    expect(conditionInfo(gameData, base)).toBeNull();
    const fever = with_({ condition: { kind: 'fever', left: 48_000 } });
    expect(conditionInfo(gameData, fever)).toMatchObject({
      name: 'Fever',
      daysLeft: 2,
      bedridden: true,
    });
    const chill = conditionInfo(gameData, with_({ condition: { kind: 'chill', left: 12_000 } }));
    expect(chill?.bedridden).toBe(false);
    expect(chill?.advice).toContain('60%');
    const hurt = with_({ condition: { kind: 'injury', left: 30_000 }, patientAt: 9 });
    expect(conditionInfo(gameData, hurt)?.advice).toContain("healer's care");
    const summary = populationSummary([base, fever, hurt]);
    expect(summary).toMatchObject({ sick: 1, injured: 1 });
  });

  it('tones needs by how worrying they are', () => {
    const lines = needLines(
      with_({ health: 25_000, hunger: 85_000, thirst: 10_000, energy: 70_000 }),
    );
    const tone = (key: string) => lines.find((l) => l.key === key)!.tone;
    expect(tone('health')).toBe('danger');
    expect(tone('hunger')).toBe('danger');
    expect(tone('thirst')).toBe('good');
    expect(tone('energy')).toBe('good');
    expect(lines.find((l) => l.key === 'hunger')!.fill).toBeCloseTo(0.15);
  });

  it('lists skills best first with progress to the next level', () => {
    const s = with_({
      experience: { ...base.experience, woodcutting: 30_000, fishing: 0, mining: 8_000 },
    });
    const lines = skillLines(gameData, s);
    expect(lines[0]).toMatchObject({ skill: 'woodcutting', level: 3, hours: 30 });
    expect(lines[0]!.progress).toBeCloseTo((30 - 24) / (48 - 24));
    expect(lines.find((l) => l.skill === 'fishing')).toMatchObject({ level: 1, progress: 0 });
    expect(lines.find((l) => l.skill === 'mining')).toMatchObject({ level: 2, progress: 0 });
  });

  it('describes what a survivor is doing', () => {
    const camp = sim.buildings();
    expect(describeTask(gameData, camp, with_({ task: 'walking', destination: 1 }))).toBe(
      'Walking to Survivor camp',
    );
    expect(describeTask(gameData, camp, with_({ task: 'sleeping', home: null }))).toBe(
      'Sleeping rough',
    );
    expect(describeTask(gameData, camp, with_({ task: 'idle' }))).toBe(
      'Waiting for work at the camp',
    );
    expect(describeTask(gameData, camp, with_({ task: 'defending' }))).toBe(
      'Standing against the raiders',
    );
    const tower = { ...camp[0]!, id: 9, type: 'watchtower' as const };
    expect(
      describeTask(gameData, [...camp, tower], with_({ task: 'defending', destination: 9 })),
    ).toBe('Manning the watchtower');
    const world = { pois: [{ id: 0, kind: 'banditCamp', x: 1, z: 1 }] } as never;
    expect(describeTask(gameData, camp, with_({ task: 'walking' }), world, 0)).toBe(
      'Marching on the bandit camp',
    );
    expect(describeTask(gameData, camp, with_({ task: 'fighting' }), world, 0)).toBe(
      'Fighting at the bandit camp',
    );
  });

  it('summarises the population', () => {
    const people = [
      with_({ id: 1, job: 2, morale: 80_000 }),
      with_({ id: 2, site: 3, home: null, morale: 40_000 }),
      with_({ id: 3, health: 10_000, morale: 60_000 }),
    ];
    expect(populationSummary(people)).toMatchObject({
      total: 3,
      employed: 1,
      builders: 1,
      idle: 1,
      homeless: 1,
      morale: 60,
      inDanger: 1,
    });
    expect(populationSummary([])).toMatchObject({ total: 0, health: 0, morale: 0 });
    expect(workSpeed(with_({ efficiency: 1050 }))).toBe(105);
  });
});

describe('scouting', () => {
  it('names the compass direction as the minimap shows it (north is +z)', () => {
    const camp = { x: 50, z: 50 };
    expect(compassDirection(camp, { x: 80, z: 50 })).toBe('east');
    expect(compassDirection(camp, { x: 50, z: 90 })).toBe('north');
    expect(compassDirection(camp, { x: 20, z: 20 })).toBe('south-west');
    expect(compassDirection(camp, camp)).toBeNull();
  });

  it('describes a scout on their way and camping out', () => {
    const buildings = sim.buildings();
    const camp = buildings[0]!;
    const scout = { ...base, task: 'scouting' as const, scout: { x: camp.x + 40, z: camp.z } };
    expect(describeTask(gameData, buildings, scout)).toBe('Scouting the land to the east');
    expect(describeTask(gameData, buildings, { ...scout, task: 'sleeping' })).toBe(
      'Camping out for the night',
    );
  });
});
