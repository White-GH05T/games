import { describe, expect, it } from 'vitest';
import { gameServerHttpUrl } from './health';

describe('gameServerHttpUrl', () => {
  it('maps ws/wss to http/https', () => {
    expect(gameServerHttpUrl('ws://localhost:2567')).toBe('http://localhost:2567');
    expect(gameServerHttpUrl('wss://play.example.com')).toBe('https://play.example.com');
  });
});
