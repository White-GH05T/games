const ADJECTIVES = [
  'amber',
  'ashen',
  'bitter',
  'cold',
  'copper',
  'distant',
  'dusky',
  'emerald',
  'frozen',
  'golden',
  'hollow',
  'iron',
  'lonely',
  'misty',
  'mossy',
  'quiet',
  'rugged',
  'silver',
  'stony',
  'wild',
];
const NOUNS = [
  'basin',
  'bluff',
  'brook',
  'canyon',
  'cove',
  'delta',
  'fen',
  'fjord',
  'glade',
  'grove',
  'heath',
  'hollow',
  'marsh',
  'mesa',
  'pass',
  'ridge',
  'river',
  'steppe',
  'thicket',
  'vale',
];

/** A memorable random world seed such as "misty-vale-4821". Not part of the simulation. */
export function randomSeed(): string {
  const values = crypto.getRandomValues(new Uint32Array(3));
  const [a = 0, b = 0, c = 0] = values;
  return `${ADJECTIVES[a % ADJECTIVES.length]}-${NOUNS[b % NOUNS.length]}-${1000 + (c % 9000)}`;
}
