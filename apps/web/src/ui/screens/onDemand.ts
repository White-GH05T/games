import { createElement, lazy, useState, type ComponentType } from 'react';

/**
 * A screen whose code is fetched when it is first needed. `load` fetches it ahead of time: a
 * screen that is already here opens at once, without its loading page.
 */
export function onDemand(fetchScreen: () => Promise<{ default: ComponentType }>) {
  let ready: ComponentType | null = null;
  const load = async () => {
    const module = await fetchScreen();
    ready = module.default;
    return module;
  };
  const Later = lazy(load);

  function Screen() {
    // Chosen once, so a screen in use is never swapped for a fresh one.
    const [Shown] = useState<ComponentType>(() => ready ?? Later);
    return createElement(Shown);
  }

  return { Screen, load };
}
