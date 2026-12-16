import { z } from 'zod';
import { RESOURCE_IDS } from './ids.js';
import { ResourceAmountsSchema } from './building-schemas.js';

const RangeSchema = (max: number) =>
  z
    .strictObject({ min: z.number().min(0).max(max), max: z.number().min(0).max(max) })
    .refine((r) => r.min <= r.max, { message: 'min must not exceed max' });

const share = z.number().min(0).max(1);

/**
 * Bandit raids: once the settlement is worth robbing, the bandit camps near it send bands
 * of raiders to take its stores.
 */
export const RaidsDefSchema = z.strictObject({
  /** Bandit camps within this many tiles of the camp raid the settlement. */
  range: z.number().int().min(10).max(300),
  /** No raids before this day of the game (day 1 is the first). */
  firstDay: z.number().int().min(1).max(400),
  /** Raids come only once the settlement has this many survivors. */
  minSurvivors: z.number().int().min(1).max(200),
  /** Chance each day that a rested bandit camp sends a raid (rolled hourly). */
  chancePerDay: share,
  /** Multiplier on the hourly chance at night. */
  nightFactor: z.number().min(0).max(10),
  /** Days a bandit camp waits after a raid before the next. */
  restDays: z.number().min(0).max(100),
  /** Raiders in a band, before the difficulty's threat strength. */
  size: RangeSchema(30),
  /** One more raider for every this many survivors beyond `minSurvivors`. */
  survivorsPerExtraRaider: z.number().int().min(1).max(100),
  walkTilesPerHour: z.number().positive().max(300),
  /** The settlement sees raiders and gathers its defenders when they come this close. */
  alarmRange: z.number().positive().max(100),
  /** Raiders who get this close to the camp unopposed loot its stores. */
  lootRange: z.number().positive().max(20),
  /** Units each raider carries off, taken from these resources in order. */
  carry: z.number().positive().max(500),
  loot: z.array(z.enum(RESOURCE_IDS)).min(1),
  /** A band that has not reached the settlement by then turns back. */
  giveUpHours: z.number().positive().max(72),
  raider: z.strictObject({
    /** Health of one raider: the band loses a raider per this much damage. */
    health: z.number().positive().max(500),
    /** Chance per round that a raider lands a blow. */
    hitChance: share,
    /** Health a defender loses from a blow. */
    harm: RangeSchema(100),
    /** Damage a raider does to a wall or gate in a round, before its armour. */
    wallDamage: RangeSchema(200),
  }),
  /**
   * Raiders break through a wall rather than walk round it when the way round is longer
   * than this many tiles.
   */
  wallDetour: z.number().int().min(1).max(25),
  /** The band flees once this share of its raiders have fallen. */
  breakShare: share,
});
export type RaidsDef = z.infer<typeof RaidsDefSchema>;

/** How fights are fought, in rounds, between raiders and the settlement's defenders. */
export const FightDefSchema = z.strictObject({
  /** Game minutes per round of blows. */
  roundMinutes: z.number().int().min(1).max(60),
  /** Defenders and raiders this close (tiles) fight. */
  engageRange: z.number().positive().max(20),
  /** Defenders gather this many tiles from the camp's centre, towards the raiders. */
  rallyDistance: z.number().min(0).max(30),
  /** Survivors with less health than this do not fight. */
  minHealth: z.number().min(0).max(100),
  defender: z.strictObject({
    /** Chance per round that a defender lands a blow. */
    hitChance: share,
    /** Damage a blow does, scaled by the defender's health. */
    damage: RangeSchema(200),
  }),
  /** Defenders whose health falls below this leave the fight wounded. */
  woundedHealth: z.number().min(0).max(100),
  /** Days such wounds keep them in bed. */
  woundDays: RangeSchema(30),
  /** What each level of combat skill above the first adds to a fighter's aim and blows. */
  skill: z.strictObject({
    hitPerLevel: z.number().min(0).max(0.1),
    damagePerLevel: z.number().min(0).max(0.5),
  }),
  /** Fighting a round trains combat as much as this many rounds of drill. */
  practiceFactor: z.number().min(0).max(20),
});
export type FightDef = z.infer<typeof FightDefSchema>;

/**
 * Arms the defenders take from the stores, best first: one `perFighter` of the resource
 * arms a defender, and is lost when it breaks. Nothing is used up otherwise.
 */
export const ArmsDefSchema = z.strictObject({
  resource: z.enum(RESOURCE_IDS),
  name: z.string().min(1),
  perFighter: z.number().positive().max(10),
  /** Added to the chance of landing a blow. */
  hit: share,
  /** Added to a blow's damage, as a share of it. */
  damage: z.number().min(0).max(5),
  /** Chance per round of fighting that it breaks. */
  breakChance: share,
});
export type ArmsDef = z.infer<typeof ArmsDefSchema>;

/** Who holds a threat's lair, and what clearing it yields. */
export const ThreatDefSchema = z.strictObject({
  /** What the defenders are called, plural ("wolves"). */
  foes: z.string().min(1),
  /** How many hold it, before the difficulty's threat strength. */
  count: RangeSchema(30),
  /** Health of one: the lair loses a defender per this much damage. */
  health: z.number().positive().max(500),
  /** Chance per round that one lands a blow on an attacker. */
  hitChance: share,
  /** Health an attacker loses from a blow. */
  harm: RangeSchema(100),
  /** Found in the lair once it is cleared. */
  spoils: ResourceAmountsSchema,
});
export type ThreatDef = z.infer<typeof ThreatDefSchema>;

/** Parties the settlement sends out to clear wolf dens and bandit camps for good. */
export const AssaultDefSchema = z.strictObject({
  /** Most fighters one party may take. */
  maxParty: z.number().int().min(1).max(30),
  /** Fighters this close (tiles) to the lair fight its holders. */
  engageRange: z.number().positive().max(10),
  wolfDen: ThreatDefSchema,
  banditCamp: ThreatDefSchema,
});
export type AssaultDef = z.infer<typeof AssaultDefSchema>;

export const CombatDefSchema = z.strictObject({
  raids: RaidsDefSchema,
  fight: FightDefSchema,
  arms: z.array(ArmsDefSchema).max(10),
  assault: AssaultDefSchema,
});
export type CombatDef = z.infer<typeof CombatDefSchema>;
