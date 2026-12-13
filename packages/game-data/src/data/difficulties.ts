import type { DifficultyId } from '../ids.js';
import type { DifficultyDef } from '../schemas.js';

export const difficulties: Record<DifficultyId, DifficultyDef> = {
  easy: {
    id: 'easy',
    name: 'Easy',
    description: 'Generous supplies, forgiving needs and rare, weak threats. Learn the ropes.',
    startingSurvivors: 10,
    startingResources: { wood: 120, stone: 60, food: 200, water: 150, tools: 20, clothing: 12 },
    modifiers: {
      production: 1.25,
      consumption: 0.8,
      constructionCost: 0.8,
      researchCost: 0.8,
      threatStrength: 0.6,
      threatFrequency: 0.5,
    },
  },
  normal: {
    id: 'normal',
    name: 'Normal',
    description: 'A fair struggle. Plan ahead and your settlement will prosper.',
    startingSurvivors: 8,
    startingResources: { wood: 80, stone: 30, food: 120, water: 100, tools: 12, clothing: 8 },
    modifiers: {
      production: 1,
      consumption: 1,
      constructionCost: 1,
      researchCost: 1,
      threatStrength: 1,
      threatFrequency: 1,
    },
  },
  hard: {
    id: 'hard',
    name: 'Hard',
    description: 'Scarce supplies, harsh seasons and relentless threats. Every decision matters.',
    startingSurvivors: 6,
    startingResources: { wood: 40, stone: 10, food: 60, water: 60, tools: 6, clothing: 4 },
    modifiers: {
      production: 0.85,
      consumption: 1.2,
      constructionCost: 1.25,
      researchCost: 1.3,
      threatStrength: 1.4,
      threatFrequency: 1.6,
    },
  },
};
