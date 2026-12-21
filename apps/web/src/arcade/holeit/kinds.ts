/**
 * Everything a Hole It world can hold, across all its themes: footprint, height and colours.
 * Sizes are in world units; the hole starts 24 units wide in radius.
 */

export type ObjectKind =
  // City
  | 'person'
  | 'cone'
  | 'hydrant'
  | 'bin'
  | 'lamp'
  | 'bench'
  | 'bush'
  | 'tree'
  | 'car'
  | 'van'
  | 'bus'
  | 'fountain'
  | 'kiosk'
  | 'house'
  | 'shop'
  | 'office'
  | 'tower'
  // Forest
  | 'flower'
  | 'mushroom'
  | 'rock'
  | 'stump'
  | 'rabbit'
  | 'fox'
  | 'log'
  | 'pine'
  | 'deer'
  | 'bear'
  | 'tent'
  | 'cabin'
  | 'boulder'
  | 'bigpine'
  // Sea
  | 'shell'
  | 'starfish'
  | 'crab'
  | 'fish'
  | 'coral'
  | 'buoy'
  | 'turtle'
  | 'umbrella'
  | 'surfboard'
  | 'palm'
  | 'dolphin'
  | 'boat'
  | 'hut'
  | 'yacht'
  | 'whale'
  | 'lighthouse'
  | 'ship'
  // Fruit picnic
  | 'blueberry'
  | 'grape'
  | 'cherry'
  | 'ladybug'
  | 'ant'
  | 'strawberry'
  | 'lemon'
  | 'apple'
  | 'orange'
  | 'pear'
  | 'banana'
  | 'coconut'
  | 'pineapple'
  | 'juice'
  | 'melon'
  | 'watermelon'
  | 'basket'
  // Farm
  | 'corn'
  | 'chicken'
  | 'pumpkin'
  | 'sheep'
  | 'pig'
  | 'haybale'
  | 'fence'
  | 'scarecrow'
  | 'cow'
  | 'tractor'
  | 'barn'
  | 'silo'
  | 'windmill'
  // Candy land
  | 'candy'
  | 'gumdrop'
  | 'gumball'
  | 'gummy'
  | 'lollipop'
  | 'cupcake'
  | 'icecream'
  | 'candycane'
  | 'donut'
  | 'chocolate'
  | 'cake'
  | 'gingerhouse'
  | 'candytower'
  // Desert
  | 'scorpion'
  | 'lizard'
  | 'skull'
  | 'pot'
  | 'tumbleweed'
  | 'cactus'
  | 'well'
  | 'camel'
  | 'jeep'
  | 'obelisk'
  | 'sphinx'
  | 'mesa'
  | 'pyramid'
  // Snow
  | 'snowball'
  | 'gift'
  | 'penguin'
  | 'seal'
  | 'snowman'
  | 'sled'
  | 'snowmobile'
  | 'fir'
  | 'reindeer'
  | 'polarbear'
  | 'igloo'
  | 'chalet'
  | 'iceberg'
  // Space
  | 'crystal'
  | 'alien'
  | 'astronaut'
  | 'meteor'
  | 'rover'
  | 'satellite'
  | 'ufo'
  | 'dish'
  | 'dome'
  | 'rocket'
  | 'station';

export interface KindSpec {
  w: number;
  h: number;
  height: number;
  colors: string[];
  /** Buildings and other big pieces vary a little in size. */
  big?: true;
}

const s = (w: number, h: number, height: number, colors: string[], big?: true): KindSpec =>
  big ? { w, h, height, colors, big } : { w, h, height, colors };

export const SPECS: Record<ObjectKind, KindSpec> = {
  // City
  person: s(8, 8, 10, ['#e86f5a', '#4f8fd6', '#f2c14e', '#7fc07a', '#c77dd8']),
  cone: s(9, 9, 9, ['#ff8a2b']),
  hydrant: s(10, 10, 10, ['#d8423a']),
  bin: s(12, 12, 12, ['#4c6b54', '#5a6470']),
  lamp: s(10, 10, 34, ['#3b434c']),
  bench: s(28, 10, 8, ['#9a6a3f']),
  bush: s(20, 20, 12, ['#4f8f45', '#5c9e4c']),
  tree: s(34, 34, 30, ['#3f8a46', '#4d9a4a', '#2f7a43']),
  car: s(40, 20, 14, ['#d94a3d', '#3d7fd9', '#f0c93a', '#eeeeee', '#2c2f36', '#3fae7a']),
  van: s(54, 24, 20, ['#f4f1ea', '#7d8ea3', '#d98a3d']),
  bus: s(92, 28, 26, ['#f0b429', '#3e7bd1']),
  fountain: s(60, 60, 10, ['#9fb5c4']),
  kiosk: s(40, 34, 26, ['#d9714a', '#4aa3d9', '#e5c15a']),
  house: s(86, 72, 44, ['#e0b38a', '#cfd6dd', '#e6d2a8', '#b9c9a7', '#d7a7a1'], true),
  shop: s(120, 90, 56, ['#c9b49a', '#a8b6c6', '#d6c08f'], true),
  office: s(150, 140, 120, ['#8fa3b8', '#a0a9b3', '#7f97a9', '#b5a898'], true),
  tower: s(210, 200, 220, ['#6f8aa3', '#8794a8', '#5f7890'], true),
  // Forest
  flower: s(7, 7, 7, ['#ff6fa8', '#ffd84d', '#b77dff', '#ff8a5c', '#ffffff']),
  mushroom: s(9, 9, 10, ['#e8413a', '#c9873f', '#e8413a']),
  rock: s(14, 12, 8, ['#8d9298', '#a3a7ab']),
  stump: s(14, 14, 8, ['#8a5a35']),
  rabbit: s(10, 7, 9, ['#d9c7b0', '#8f7a66', '#f2f2f2']),
  fox: s(20, 9, 11, ['#e0742c']),
  log: s(38, 11, 10, ['#7a5030']),
  pine: s(32, 32, 52, ['#2f6e3f', '#2a6338', '#3b7d45']),
  deer: s(26, 11, 22, ['#a8723f']),
  bear: s(34, 20, 24, ['#5a3d2b', '#3a2a20']),
  tent: s(42, 42, 26, ['#ff8a3d', '#3d9be0', '#e0c23d']),
  cabin: s(90, 72, 48, ['#8a5a35', '#9c6a40'], true),
  boulder: s(70, 60, 42, ['#868b91', '#9a9ea3'], true),
  bigpine: s(110, 110, 190, ['#24603a', '#2c6b3f'], true),
  // Sea
  shell: s(8, 8, 5, ['#ffd1dc', '#fff1d6', '#ffb38a']),
  starfish: s(11, 11, 4, ['#ff7a4d', '#ffb13d', '#ff5f87']),
  crab: s(11, 8, 6, ['#e8483a']),
  fish: s(13, 6, 7, ['#ffb020', '#3dc6ff', '#ff6fa8', '#8cff6b']),
  coral: s(16, 16, 16, ['#ff6f91', '#ff9a5c', '#b77dff', '#ffd84d']),
  buoy: s(10, 10, 16, ['#ff4b3a', '#ffd84d']),
  turtle: s(22, 17, 8, ['#4f9a5a']),
  umbrella: s(26, 26, 26, ['#ff4b6e', '#3db5ff', '#ffd84d', '#5fd38a']),
  surfboard: s(30, 9, 4, ['#ff8a3d', '#3dd6c9', '#ffe14d', '#ff5fa2']),
  palm: s(30, 30, 46, ['#3e9a4f']),
  dolphin: s(36, 12, 12, ['#7d9db8']),
  boat: s(42, 18, 14, ['#ffffff', '#ff5a4a', '#3d8fd9']),
  hut: s(62, 62, 40, ['#c99a5a', '#b8864a'], true),
  yacht: s(90, 34, 34, ['#f4f6f8'], true),
  whale: s(130, 52, 40, ['#3b5f86']),
  lighthouse: s(62, 62, 150, ['#ffffff'], true),
  ship: s(200, 60, 64, ['#c8483a', '#2f5f8f']),
  // Fruit picnic
  blueberry: s(7, 7, 7, ['#3d4fbf', '#4a3d9a']),
  grape: s(8, 8, 8, ['#7a3fa8', '#8fd14f']),
  cherry: s(9, 9, 11, ['#c8102e']),
  ladybug: s(8, 7, 5, ['#e8262e']),
  ant: s(7, 4, 3, ['#2a1a12']),
  strawberry: s(11, 11, 13, ['#e8263c']),
  lemon: s(17, 12, 12, ['#ffe14d']),
  apple: s(18, 18, 18, ['#d9262e', '#7fc23a', '#f0c93a']),
  orange: s(19, 19, 19, ['#ff9a1f']),
  pear: s(17, 17, 24, ['#b8d64a']),
  banana: s(36, 12, 10, ['#ffd93d']),
  coconut: s(24, 24, 22, ['#7a4f2e']),
  pineapple: s(28, 28, 52, ['#e8a83a']),
  juice: s(22, 22, 38, ['#ff9a1f', '#ff5f87', '#b8e04a']),
  melon: s(46, 46, 40, ['#9fd46a', '#e8c25a']),
  watermelon: s(92, 62, 56, ['#2f8f3f'], true),
  basket: s(170, 150, 90, ['#c08a4a'], true),
  // Farm
  corn: s(8, 8, 26, ['#f2cf3d']),
  chicken: s(10, 8, 10, ['#ffffff', '#c8763a']),
  pumpkin: s(18, 18, 14, ['#ff8a1f']),
  sheep: s(22, 14, 15, ['#f4f1ea']),
  pig: s(22, 14, 13, ['#f4a6b0']),
  haybale: s(26, 26, 18, ['#e0c060']),
  fence: s(44, 6, 11, ['#f4f1ea', '#9c6a40']),
  scarecrow: s(16, 16, 32, ['#c9873f', '#3d7fd9']),
  cow: s(38, 17, 24, ['#ffffff', '#9c6a40']),
  tractor: s(46, 26, 28, ['#3fae4a', '#e8262e']),
  barn: s(130, 96, 86, ['#c8342a'], true),
  silo: s(64, 64, 140, ['#c9ccd1'], true),
  windmill: s(80, 80, 170, ['#f4f1ea'], true),
  // Candy land
  candy: s(9, 6, 5, ['#ff5fa2', '#5fd3ff', '#ffe14d', '#8cff6b']),
  gumdrop: s(10, 10, 10, ['#ff4b6e', '#ffb020', '#7ae05a', '#b77dff']),
  gumball: s(14, 14, 14, ['#ff4b6e', '#3db5ff', '#ffe14d', '#5fd38a']),
  gummy: s(14, 10, 17, ['#ff4b4b', '#ffb020', '#5fd38a', '#3db5ff']),
  lollipop: s(14, 14, 32, ['#ff5fa2', '#5fd3ff', '#ffd84d']),
  cupcake: s(22, 22, 24, ['#ff8ac0', '#7fd4ff', '#ffe14d']),
  icecream: s(18, 18, 38, ['#ffd1dc', '#fff3d6', '#c8f2d8']),
  candycane: s(12, 12, 46, ['#ffffff']),
  donut: s(32, 32, 11, ['#ff8ac0', '#8a5a35', '#fff3a8']),
  chocolate: s(44, 26, 9, ['#5a3320']),
  cake: s(86, 86, 64, ['#ffd1e8', '#fff3d6'], true),
  gingerhouse: s(100, 88, 84, ['#c8843f'], true),
  candytower: s(180, 180, 210, ['#ffb3d9', '#c8b8ff'], true),
  // Desert
  scorpion: s(11, 9, 6, ['#3a2a20', '#b0703a']),
  lizard: s(15, 6, 4, ['#7fa64a', '#c9a24a', '#4fae8a']),
  skull: s(11, 11, 7, ['#f2ead8']),
  pot: s(12, 12, 15, ['#c8703a', '#b8562e', '#d98a4a']),
  tumbleweed: s(15, 15, 13, ['#b8935a', '#a8834a']),
  cactus: s(16, 16, 40, ['#3f9a4a', '#4caf50', '#2f8a45']),
  well: s(32, 32, 26, ['#b8a68a']),
  camel: s(40, 15, 32, ['#d9a865', '#c99555']),
  jeep: s(44, 24, 22, ['#d9c08a', '#8a9a5a', '#c8483a']),
  obelisk: s(24, 24, 96, ['#d9b97a'], true),
  sphinx: s(140, 64, 72, ['#d9b070'], true),
  mesa: s(150, 130, 90, ['#c8643a', '#b85a32'], true),
  pyramid: s(210, 210, 160, ['#e3c07a'], true),
  // Snow
  snowball: s(8, 8, 8, ['#ffffff', '#f2f8ff']),
  gift: s(12, 12, 11, ['#e8262e', '#3fae4a', '#3d7fd9', '#ffb020']),
  penguin: s(10, 9, 15, ['#1f2a36']),
  seal: s(24, 11, 9, ['#8a96a3', '#a3adb8']),
  snowman: s(18, 18, 32, ['#ffffff']),
  sled: s(26, 12, 8, ['#c8342a', '#3d7fd9']),
  snowmobile: s(32, 15, 13, ['#ff5a1f', '#3d7fd9', '#ffd84d']),
  fir: s(30, 30, 50, ['#2f6e4f', '#2a6347']),
  reindeer: s(28, 11, 24, ['#8a5a35', '#a8723f']),
  polarbear: s(38, 21, 24, ['#f4f1ea']),
  igloo: s(62, 62, 34, ['#f4f8ff'], true),
  chalet: s(100, 80, 72, ['#8a5a35', '#9c6a40'], true),
  iceberg: s(150, 120, 110, ['#cfeeff', '#bfe6ff'], true),
  // Space
  crystal: s(8, 8, 12, ['#7fdcff', '#ff8ac0', '#b77dff', '#7ae05a']),
  alien: s(10, 10, 14, ['#7ae05a', '#5fd3ff', '#c87aff']),
  astronaut: s(10, 10, 15, ['#ffffff']),
  meteor: s(15, 15, 11, ['#6b5f55', '#7a6a5a']),
  rover: s(32, 22, 18, ['#e8e2d4', '#d9d0bd']),
  satellite: s(30, 30, 14, ['#d9a83a']),
  ufo: s(44, 44, 20, ['#9aa2ab', '#b8c0c8']),
  dish: s(42, 42, 42, ['#e8ecf0'], true),
  dome: s(84, 84, 42, ['#bfe9ff', '#c8f2d8'], true),
  rocket: s(44, 44, 160, ['#f4f6f8'], true),
  station: s(190, 190, 70, ['#c9ccd1'], true),
};

/** Score for eating something: grows with its footprint. */
export function pointsFor(kind: ObjectKind): number {
  const k = SPECS[kind];
  return Math.max(1, Math.round((k.w * k.h) / 60));
}
