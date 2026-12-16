import { describe, expect, it } from 'vitest';
import { parseClientCommand } from './protocol.js';

describe('parseClientCommand', () => {
  it('accepts a well-formed command', () => {
    const result = parseClientCommand({ seq: 3, command: { type: 'setSpeed', speed: 4 } });
    expect(result).toEqual({
      ok: true,
      value: { seq: 3, command: { type: 'setSpeed', speed: 4 } },
    });
  });

  it.each([
    { type: 'placeBuilding', building: 'shelter', x: 10, z: 12, rotation: 1 },
    { type: 'upgradeBuilding', id: 3 },
    { type: 'demolishBuilding', id: 3 },
    { type: 'setWorkers', id: 3, workers: 2 },
    { type: 'setCrop', id: 3, crop: 'wheat' },
  ])('accepts building command $type', (command) => {
    expect(parseClientCommand({ seq: 1, command })).toEqual({
      ok: true,
      value: { seq: 1, command },
    });
  });

  it.each([
    ['unknown type', { seq: 1, command: { type: 'giveMeWood', amount: 1e9 } }],
    ['unsupported speed', { seq: 1, command: { type: 'setSpeed', speed: 100 } }],
    ['extra fields', { seq: 1, command: { type: 'pause', tick: 5 } }],
    ['negative seq', { seq: -1, command: { type: 'pause' } }],
    ['client-supplied player id', { seq: 1, playerId: 'admin', command: { type: 'pause' } }],
    ['not an object', 'pause'],
    [
      'fractional tile',
      {
        seq: 1,
        command: { type: 'placeBuilding', building: 'shelter', x: 1.5, z: 2, rotation: 0 },
      },
    ],
    [
      'bad rotation',
      { seq: 1, command: { type: 'placeBuilding', building: 'shelter', x: 1, z: 2, rotation: 4 } },
    ],
    [
      'empty building id',
      { seq: 1, command: { type: 'placeBuilding', building: '', x: 1, z: 2, rotation: 0 } },
    ],
    ['zero entity id', { seq: 1, command: { type: 'upgradeBuilding', id: 0 } }],
    ['negative workers', { seq: 1, command: { type: 'setWorkers', id: 2, workers: -1 } }],
  ])('rejects %s', (_label, input) => {
    const result = parseClientCommand(input);
    expect(result.ok).toBe(false);
  });
});
