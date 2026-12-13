import type { z } from 'zod';
import type { GameData } from './game-data.js';
import { SEASON_IDS } from './ids.js';
import {
  DifficultyDefSchema,
  ResourceDefSchema,
  SeasonDefSchema,
  TimingDefSchema,
} from './schemas.js';

/**
 * Validates every definition against its schema and checks cross-references between
 * definitions. Returns a list of human-readable problems; an empty list means valid.
 */
export function validateGameData(data: GameData): string[] {
  const issues: string[] = [];

  const check = (where: string, schema: z.ZodType, value: unknown): void => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push(
          `${where}${issue.path.length ? '.' + issue.path.join('.') : ''}: ${issue.message}`,
        );
      }
    }
  };

  for (const [key, def] of Object.entries(data.resources)) {
    check(`resources.${key}`, ResourceDefSchema, def);
    if (def.id !== key) issues.push(`resources.${key}: id "${def.id}" does not match its key`);
    if (def.category === 'food' && def.nutrition === undefined) {
      issues.push(`resources.${key}: food resources must define nutrition`);
    }
    if (def.category !== 'food' && def.nutrition !== undefined) {
      issues.push(`resources.${key}: only food resources may define nutrition`);
    }
  }

  for (const [key, def] of Object.entries(data.difficulties)) {
    check(`difficulties.${key}`, DifficultyDefSchema, def);
    if (def.id !== key) issues.push(`difficulties.${key}: id "${def.id}" does not match its key`);
    for (const resourceId of Object.keys(def.startingResources)) {
      if (!(resourceId in data.resources)) {
        issues.push(`difficulties.${key}.startingResources: unknown resource "${resourceId}"`);
      }
    }
  }

  data.seasons.forEach((season, i) => check(`seasons[${i}]`, SeasonDefSchema, season));
  const seasonOrder = data.seasons.map((s) => s.id).join(',');
  if (seasonOrder !== SEASON_IDS.join(',')) {
    issues.push(`seasons: expected order ${SEASON_IDS.join(',')}, got ${seasonOrder}`);
  }

  check('timing', TimingDefSchema, data.timing);

  return issues;
}

/** Throws with every problem listed if the data is invalid. */
export function assertValidGameData(data: GameData): void {
  const issues = validateGameData(data);
  if (issues.length > 0) {
    throw new Error(`Invalid game data:\n  - ${issues.join('\n  - ')}`);
  }
}
