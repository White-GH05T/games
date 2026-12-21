import { describe, expect, it } from 'vitest';
import { SCREEN_PATHS, screenFromHash } from './appStore';

describe('page addresses', () => {
  it('maps every screen to its own address and back', () => {
    for (const [screen, path] of Object.entries(SCREEN_PATHS))
      expect(screenFromHash(path ? `#/${path}` : '')).toBe(screen);
  });

  it('falls back to the games list for unknown addresses', () => {
    expect(screenFromHash('#/nope')).toBe('menu');
    expect(screenFromHash('#/carrom/')).toBe('carrom');
  });
});
