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
    ['unknown type', { seq: 1, command: { type: 'giveMeWood', amount: 1e9 } }],
    ['unsupported speed', { seq: 1, command: { type: 'setSpeed', speed: 100 } }],
    ['extra fields', { seq: 1, command: { type: 'pause', tick: 5 } }],
    ['negative seq', { seq: -1, command: { type: 'pause' } }],
    ['client-supplied player id', { seq: 1, playerId: 'admin', command: { type: 'pause' } }],
    ['not an object', 'pause'],
  ])('rejects %s', (_label, input) => {
    const result = parseClientCommand(input);
    expect(result.ok).toBe(false);
  });
});
