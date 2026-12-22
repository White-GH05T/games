import { useId } from 'react';
import {
  Apple,
  ArrowBigUpDash,
  Asterisk,
  Bomb,
  BicepsFlexed,
  Bird,
  BowArrow,
  Bug,
  Building,
  Building2,
  CakeSlice,
  Candy,
  Car,
  Cherry,
  Citrus,
  Coins,
  Crosshair,
  FastForward,
  Fish,
  Flame,
  Footprints,
  Ghost,
  Globe,
  Heart,
  HeartPulse,
  House,
  Lollipop,
  Magnet,
  MountainSnow,
  Orbit,
  PawPrint,
  Pyramid,
  Rocket,
  Sailboat,
  Satellite,
  Shell,
  Shield,
  Shrub,
  Snowflake,
  Sparkles,
  Sprout,
  Sun,
  Sword,
  Swords,
  Target,
  Tornado,
  Tractor,
  TreePine,
  Trees,
  Warehouse,
  Waves,
  Wheat,
  Zap,
  Wind,
  ShieldPlus,
  ShieldHalf,
  FlipHorizontal2,
  Hammer,
  Hexagon,
  FlameKindling,
  Slice,
  Hourglass,
  Rainbow,
  PocketKnife,
  Axe,
  Slash,
  CircleDot,
  Moon,
  Scissors,
  Radiation,
  Disc3,
  FlaskConical,
  Users,
  Volcano,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react';

/**
 * Icons that game data can name. The data files hold the name, so they stay free of React,
 * and the screens draw it with {@link GameIcon}.
 */
export const ICONS = {
  apple: Apple,
  arrowUp: ArrowBigUpDash,
  asterisk: Asterisk,
  bicep: BicepsFlexed,
  bird: Bird,
  bomb: Bomb,
  bow: BowArrow,
  bug: Bug,
  building: Building,
  city: Building2,
  cake: CakeSlice,
  candy: Candy,
  car: Car,
  cherry: Cherry,
  citrus: Citrus,
  coins: Coins,
  crosshair: Crosshair,
  fastForward: FastForward,
  fish: Fish,
  flame: Flame,
  footprints: Footprints,
  ghost: Ghost,
  globe: Globe,
  heart: Heart,
  heartPulse: HeartPulse,
  house: House,
  lollipop: Lollipop,
  magnet: Magnet,
  mountainSnow: MountainSnow,
  orbit: Orbit,
  paw: PawPrint,
  pyramid: Pyramid,
  rocket: Rocket,
  sailboat: Sailboat,
  satellite: Satellite,
  shell: Shell,
  shield: Shield,
  shrub: Shrub,
  snowflake: Snowflake,
  sparkles: Sparkles,
  sprout: Sprout,
  sun: Sun,
  sword: Sword,
  swords: Swords,
  target: Target,
  tornado: Tornado,
  tractor: Tractor,
  treePine: TreePine,
  trees: Trees,
  warehouse: Warehouse,
  waves: Waves,
  wheat: Wheat,
  zap: Zap,
  wind: Wind,
  shieldPlus: ShieldPlus,
  shieldHalf: ShieldHalf,
  mirror: FlipHorizontal2,
  hammer: Hammer,
  hexagon: Hexagon,
  flameKindling: FlameKindling,
  slice: Slice,
  hourglass: Hourglass,
  rainbow: Rainbow,
  pocketKnife: PocketKnife,
  axe: Axe,
  slash: Slash,
  circleDot: CircleDot,
  moon: Moon,
  scissors: Scissors,
  radiation: Radiation,
  disc: Disc3,
  flask: FlaskConical,
  dragon: Volcano,
  users: Users,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** Draws an icon that game data names. */
export function GameIcon({ name, ...props }: { name: IconName } & LucideProps) {
  const Icon = ICONS[name];
  return <Icon aria-hidden="true" {...props} />;
}

/** A gold coin, for prices and coin counts. */
export function CoinIcon({ className = 'h-4 w-4' }: { className?: string }) {
  const uid = `c${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={uid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff3b0" />
          <stop offset="45%" stopColor="#ffcc33" />
          <stop offset="100%" stopColor="#c27c0e" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="10.5" fill={`url(#${uid})`} stroke="#8a5200" strokeWidth="1" />
      <circle cx="12" cy="12" r="7" fill="none" stroke="#8a5200" strokeOpacity="0.55" />
      <path
        d="M12 7.5 l1.3 2.9 3.1 .3 -2.35 2.05 .7 3.05 -2.75 -1.6 -2.75 1.6 .7 -3.05 -2.35 -2.05 3.1 -.3 Z"
        fill="#8a5200"
        fillOpacity="0.75"
      />
    </svg>
  );
}
