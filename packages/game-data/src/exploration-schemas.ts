import { z } from 'zod';

/**
 * Exploration: the fog of war lifts where survivors and buildings can see, and scouts
 * sent out to a spot see farther.
 */
export const ExplorationDefSchema = z.strictObject({
  /** Tiles around the starting camp's centre known when the settlement is founded. */
  startRadius: z.number().int().min(4).max(64),
  /** How far (tiles) a survivor sees. */
  survivorSight: z.number().int().min(1).max(30),
  /** How far a survivor out scouting sees. */
  scoutSight: z.number().int().min(1).max(40),
  /** How far a building sees from its footprint's edge, unless its level says otherwise. */
  buildingSight: z.number().int().min(0).max(30),
  /** Search limit for a scout's path; trips are longer than walks to work. */
  scoutSearchNodes: z.number().int().min(1000).max(500_000),
  /** Ticks between updates of what survivors have seen. */
  revealEveryTicks: z.number().int().min(1).max(120),
});
export type ExplorationDef = z.infer<typeof ExplorationDefSchema>;
