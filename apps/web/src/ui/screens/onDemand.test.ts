import { createElement, Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { onDemand } from './onDemand';

describe('onDemand', () => {
  const setup = () => {
    const fetchScreen = vi.fn(async () => ({ default: () => createElement('p', null, 'Board') }));
    const screen = onDemand(fetchScreen);
    const show = () =>
      renderToString(
        createElement(Suspense, { fallback: 'Setting up…' }, createElement(screen.Screen)),
      );
    return { fetchScreen, screen, show };
  };

  it('shows the loading page while the screen is being fetched', () => {
    const { fetchScreen, show } = setup();
    expect(show()).toContain('Setting up…');
    expect(fetchScreen).toHaveBeenCalledTimes(1);
  });

  it('opens at once when it was fetched ahead', async () => {
    const { fetchScreen, screen, show } = setup();
    await screen.load();
    expect(show()).toContain('Board');
    expect(show()).not.toContain('Setting up…');
    expect(fetchScreen).toHaveBeenCalledTimes(1);
  });
});
