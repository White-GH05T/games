import type { DiseaseId } from '../ids.js';
import type { DiseaseDef, HealthDef } from '../health-schemas.js';

/**
 * Balance notes: in a fed, housed, heated settlement someone falls ill every couple of
 * weeks; cold, hunger, exhaustion and one-food diets multiply that, and the sick spread it
 * to those they live and work with. A fever untreated costs about 40 health over its
 * course, enough to kill someone already weakened; a healer's hut with medicine cuts that
 * to a quarter and halves the time.
 */
export const diseases: Record<DiseaseId, DiseaseDef> = {
  chill: {
    id: 'chill',
    name: 'Chill',
    description: 'A cough and shivers from cold and damp. Slows work; rarely dangerous.',
    chancePerDay: 0.006,
    seasons: { autumn: 1.5, winter: 3 },
    risks: { cold: 4, hungry: 1.5, thirsty: 1, exhausted: 2, homeless: 2.5, poorDiet: 1.5 },
    contagion: 0.05,
    days: { min: 2, max: 4 },
    harmPerHour: 0.1,
    workSpeed: 0.6,
    mood: -8,
  },
  fever: {
    id: 'fever',
    name: 'Fever',
    description: 'A burning fever that keeps the sick abed and can kill the weak.',
    chancePerDay: 0.0015,
    seasons: { summer: 1.5, autumn: 1.2 },
    risks: { cold: 1.5, hungry: 2, thirsty: 1.5, exhausted: 2.5, homeless: 2, poorDiet: 2 },
    contagion: 0.07,
    days: { min: 3, max: 6 },
    harmPerHour: 0.4,
    workSpeed: 0,
    mood: -15,
  },
  flux: {
    id: 'flux',
    name: 'Flux',
    description: 'A sickness of the gut from hunger, thirst and bad food. Keeps them abed.',
    chancePerDay: 0.001,
    seasons: { summer: 2 },
    risks: { cold: 1, hungry: 3, thirsty: 4, exhausted: 1.5, homeless: 1.5, poorDiet: 2.5 },
    contagion: 0.04,
    days: { min: 2, max: 5 },
    harmPerHour: 0.35,
    workSpeed: 0,
    mood: -12,
  },
};

export const health: HealthDef = {
  injuries: {
    chancePerWorkHour: { woodcutting: 0.0012, mining: 0.0015, construction: 0.0008 },
    badWeather: 2.5,
    harm: { min: 10, max: 35 },
    days: { min: 2, max: 6 },
    mood: -10,
  },
  diet: { moodPerExtraFood: 3, maxMood: 9, poorAtMost: 1 },
  bedRestRecovery: 1.5,
};
