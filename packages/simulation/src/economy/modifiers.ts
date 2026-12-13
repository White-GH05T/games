import type { DifficultyId, GameData, SeasonId } from '@frontier/game-data';

/** What a modifier scales. */
export type ModifierTarget = 'production' | 'consumption' | 'spoilage';

/**
 * A named multiplier on an economic flow. Modifiers are derived from game state and data
 * (difficulty, season; later research, buildings and events), never stored, and listed in
 * the UI so players can see why numbers are what they are.
 */
export interface Modifier {
  readonly id: string;
  readonly label: string;
  readonly target: ModifierTarget;
  readonly factor: number;
}

/** Modifiers active for a difficulty in a season. Neutral (×1) modifiers are omitted. */
export function activeModifiers(
  difficulty: DifficultyId,
  season: SeasonId,
  data: GameData,
): Modifier[] {
  const diff = data.difficulties[difficulty];
  const seasonDef = data.seasons.find((s) => s.id === season);
  const all: Modifier[] = [
    {
      id: `difficulty.production`,
      label: `${diff.name} difficulty`,
      target: 'production',
      factor: diff.modifiers.production,
    },
    {
      id: `difficulty.consumption`,
      label: `${diff.name} difficulty`,
      target: 'consumption',
      factor: diff.modifiers.consumption,
    },
    {
      id: `season.spoilage`,
      label: seasonDef ? seasonDef.name : season,
      target: 'spoilage',
      factor: seasonDef?.spoilage ?? 1,
    },
  ];
  return all.filter((m) => m.factor !== 1);
}

/** Combined multiplier for a target (product of the matching modifiers). */
export function factorFor(modifiers: readonly Modifier[], target: ModifierTarget): number {
  let factor = 1;
  for (const m of modifiers) if (m.target === target) factor *= m.factor;
  return factor;
}
