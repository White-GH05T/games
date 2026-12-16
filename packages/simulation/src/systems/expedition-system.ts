import { updateExpedition } from '../expeditions/expeditions.js';
import type { System } from './system.js';

/**
 * Expeditions, every tick: each party away is reckoned once a day (rations, mishaps,
 * finds, deaths, turning back) and moves on when a stage of its journey ends.
 */
export const expeditionSystem: System = {
  name: 'expeditions',
  update(state, ctx) {
    for (const e of [...state.expeditions.list]) updateExpedition(state, ctx, e);
  },
};
