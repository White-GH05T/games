import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BOOSTERS,
  CATEGORY_INFO,
  COSTUMES,
  COSTUME_IDS,
  WEAPON_IDS,
  armoryCost,
  type CostumeId,
  DIFFICULTIES,
  DIFFICULTY_INFO,
  FORGE,
  FORGE_IDS,
  MAX_WEAPON_LEVEL,
  PLAYER_COLORS,
  RARITIES,
  RARITY_INFO,
  SKILL_TAG_INFO,
  STARTERS,
  STAT_BOOSTS,
  WEAPONS,
  costumeLook,
  forgeCost,
  weaponStats,
  type Difficulty,
  type Rarity,
  type SkillTag,
  type WeaponId,
} from '../../arcade/sticky/content';
import { StickyGame, type FighterHud, type StickyHud } from '../../arcade/sticky/StickyGame';
import { StickyRenderer } from '../../arcade/sticky/render';
import type { Choice } from '../../arcade/sticky/world';
import {
  ArrowLeft,
  Crown,
  Drumstick,
  Feather,
  Flame,
  Gift,
  Heart,
  Check,
  Pause,
  Play,
  Shirt,
  Sword,
  ShieldPlus,
  Skull,
  Swords,
  Timer,
  Trophy,
  Hammer,
  User,
  Users,
} from 'lucide-react';
import { useApp } from '../../state/appStore';
import { GameLogo } from '../components/GameLogo';
import { CoinIcon, GameIcon, type IconName } from '../components/icons';

function formatTime(seconds: number) {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** What a weapon card says it will do at `level`. */
function upgradeText(id: WeaponId, level: number): string {
  if (level <= 1) return WEAPONS[id].blurb;
  const a = weaponStats(id, level - 1);
  const b = weaponStats(id, level);
  if (id === 'magnetpulse')
    return `Collects every ${b.cooldown} seconds instead of every ${a.cooldown}.`;
  const parts: string[] = [];
  if (b.damage > a.damage)
    parts.push(`+${Math.round(((b.damage - a.damage) / a.damage) * 100)}% damage`);
  const unit: Partial<Record<WeaponId, string>> = {
    orbs: 'orb',
    daggers: 'stab',
    axe: 'cleave',
    katana: 'cut',
    flail: 'ball',
    scythe: 'spin',
    voidcut: 'cut',
    tsunami: 'wave',
    meteor: 'meteor',
    iceprison: 'ice prison',
    phantom: 'blade',
    prism: 'beam',
    glaive: 'glaive',
    mines: 'mine',
    flask: 'flask',
    breath: 'cone',
    clone: 'clone',
    laser: 'laser',
  };
  if (b.count > a.count) parts.push(`+${b.count - a.count} ${unit[id] ?? 'hit'}`);
  if (b.cooldown < a.cooldown) parts.push('faster');
  if (b.area > a.area) parts.push('bigger');
  if (b.pierce > a.pierce && b.pierce < 50) parts.push('pierces more');
  if (b.duration > a.duration) {
    const longer: Partial<Record<WeaponId, string>> = {
      vortex: 'lasts longer',
      quake: 'stuns longer',
      iceprison: 'freezes longer',
      meteor: 'burns longer',
      flask: 'poisons longer',
      clone: 'clones last longer',
      laser: 'sweeps longer',
    };
    const text = longer[id];
    if (text) parts.push(text);
  }
  if (id === 'timewarp' && b.speed < a.speed) parts.push('slows more');
  if (WEAPONS[id].tags.includes('kill')) parts.push('hits bosses harder');
  if (id === 'prism' && b.speed > a.speed) parts.push('spins faster');
  return parts.join(', ') || 'Stronger.';
}

function choiceView(c: Choice): {
  icon: IconName | 'feast';
  title: string;
  tag: string;
  /** Colour of the tag line: the weapon family, or the card's own colour. */
  color: string;
  rarity: Rarity;
  text: string;
  isNew: boolean;
  tags: SkillTag[];
} {
  switch (c.type) {
    case 'weapon': {
      const w = WEAPONS[c.id];
      const cat = CATEGORY_INFO[w.category];
      return {
        icon: w.icon,
        title: w.name,
        tag: c.isNew ? `New ${cat.label.toLowerCase()}` : `Level ${c.level - 1} → ${c.level}`,
        color: cat.color,
        rarity: w.rarity,
        text: upgradeText(c.id, c.level),
        isNew: c.isNew,
        tags: w.tags,
      };
    }
    case 'stat': {
      const s = STAT_BOOSTS[c.id];
      return {
        icon: s.icon,
        title: s.name,
        tag: `Upgrade ${c.level}/${s.max}`,
        color: '#ff9bd0',
        rarity: s.rarity,
        text: s.blurb,
        isNew: false,
        tags: s.tags ?? [],
      };
    }
    case 'boost': {
      const b = BOOSTERS[c.id];
      return {
        icon: b.icon,
        title: b.name,
        tag: c.level > 1 ? `Booster ×${c.level}` : 'Booster · stacks forever',
        color: b.color,
        rarity: 'epic',
        text: b.blurb,
        isNew: false,
        tags: [],
      };
    }
    case 'heal':
      return {
        icon: 'feast',
        title: 'Feast',
        tag: 'Recover',
        color: '#ff6b9a',
        rarity: 'normal',
        text: `Heal ${c.amount} health.`,
        isNew: false,
        tags: [],
      };
    case 'gold':
      return {
        icon: 'coins',
        title: 'Gold pouch',
        tag: 'Treasure',
        color: '#ffd84d',
        rarity: 'normal',
        text: `+${c.amount} gold.`,
        isNew: false,
        tags: [],
      };
  }
}

/** The class of a weapon, power or boost: Normal, Rare, Epic or Legendary. */
function RarityBadge({ rarity, small }: { rarity: Rarity; small?: boolean }) {
  const info = RARITY_INFO[rarity];
  return (
    <span
      className={`inline-flex items-center rounded-full border font-black tracking-wider uppercase ${small ? 'px-1.5 text-[9px]' : 'px-2 py-px text-[10px]'} ${rarity === 'legendary' ? 'rarity-legendary' : ''}`}
      style={{ color: info.color, borderColor: `${info.color}99`, background: `${info.color}1f` }}
      data-testid="sticky-rarity"
    >
      {info.label}
    </span>
  );
}

/** What a skill does: AOE (area damage), CC (crowd control) or DEF (defence). */
function TagChip({ tag }: { tag: SkillTag }) {
  const info = SKILL_TAG_INFO[tag];
  return (
    <span
      className="inline-flex items-center rounded px-1 text-[9px] font-black tracking-wider"
      style={{ color: '#000', background: info.color }}
      title={info.title}
      data-testid="sticky-tag"
    >
      {info.label}
    </span>
  );
}

/** Card frame in the colour of its class; Legendary cards shimmer. */
function rarityFrame(rarity: Rarity, glow = 18) {
  const c = RARITY_INFO[rarity].color;
  return { borderColor: c, boxShadow: `0 0 ${glow}px ${c}${rarity === 'normal' ? '33' : '66'}` };
}

function ChoiceIcon({ icon, className }: { icon: IconName | 'feast'; className: string }) {
  return icon === 'feast' ? (
    <Drumstick className={className} aria-hidden="true" />
  ) : (
    <GameIcon name={icon} className={className} />
  );
}

function Bar({
  value,
  max,
  from,
  to,
  label,
  testId,
}: {
  value: number;
  max: number;
  from: string;
  to: string;
  label: ReactNode;
  testId?: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div className="relative h-4 overflow-hidden rounded-full border-2 border-white/25 bg-black/45 shadow-inner sm:h-5">
      <div
        className="h-full rounded-full transition-[width] duration-150"
        style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${from}, ${to})` }}
      />
      <span
        className="absolute inset-0 flex items-center justify-center gap-1 text-[10px] leading-none font-extrabold text-white [text-shadow:0_1px_2px_#000] sm:text-xs"
        data-testid={testId}
      >
        {label}
      </span>
    </div>
  );
}

function Pill({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div
      className="flex items-center gap-1 rounded-full border-2 border-white/20 bg-black/45 px-2.5 py-0.5 text-sm font-extrabold text-white tabular-nums backdrop-blur sm:px-3 sm:text-base"
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function GlowButton({
  children,
  onClick,
  tone = 'pink',
  label,
  autoFocus,
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: 'pink' | 'cyan' | 'plain';
  label?: string;
  autoFocus?: boolean;
}) {
  const tones = {
    pink: 'bg-gradient-to-b from-[#ff6bd6] to-[#c2189a] shadow-[0_5px_0_#7a0f62,0_0_24px_rgba(255,107,214,0.55)]',
    cyan: 'bg-gradient-to-b from-[#5fe8ff] to-[#1f8fd6] shadow-[0_5px_0_#125a8a,0_0_24px_rgba(95,232,255,0.5)]',
    plain: 'bg-white/15 shadow-[0_4px_0_rgba(0,0,0,0.35)]',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      autoFocus={autoFocus}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3 font-display text-lg font-extrabold tracking-wide text-white uppercase transition-transform active:translate-y-1 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

function Forge({
  hud,
  onBuy,
}: {
  hud: StickyHud;
  onBuy: (id: (typeof FORGE_IDS)[number]) => void;
}) {
  const complete = FORGE_IDS.every((id) => hud.save.forge[id] >= FORGE[id].max);
  return (
    <div className="w-full">
      {complete ? (
        <p className="mb-2 rounded-xl border border-[#7dffb2]/40 bg-[#7dffb2]/10 p-2 text-xs font-bold text-[#7dffb2]">
          The Forge is complete! Spend your gold in the Armory and the Wardrobe.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {FORGE_IDS.map((id) => {
          const def = FORGE[id];
          const level = hud.save.forge[id];
          const maxed = level >= def.max;
          const cost = forgeCost(id, level);
          const afford = hud.save.gold >= cost;
          return (
            <button
              key={id}
              type="button"
              disabled={maxed || !afford}
              onClick={() => onBuy(id)}
              className="flex flex-col items-start gap-0.5 rounded-xl border-2 bg-white/5 p-2 text-left transition-colors enabled:hover:bg-white/10 disabled:opacity-60"
              style={{ borderColor: `${RARITY_INFO[def.rarity].color}66` }}
              aria-label={`Buy ${def.name}`}
            >
              <span className="flex w-full items-center justify-between text-sm font-bold text-white">
                <span className="flex items-center gap-1.5">
                  <GameIcon
                    name={def.icon}
                    className="h-4 w-4"
                    style={{ color: RARITY_INFO[def.rarity].color }}
                  />
                  {def.name}
                </span>
                <span className="text-[10px] text-white/60">
                  {level}/{def.max}
                </span>
              </span>
              <span className="text-[11px] leading-tight text-white/70">{def.blurb}</span>
              <span className="mt-auto flex w-full items-center justify-between gap-1 pt-0.5">
                <span
                  className={`flex items-center gap-1 text-xs font-extrabold ${maxed ? 'text-[#7dffb2]' : afford ? 'text-[#ffd84d]' : 'text-white/50'}`}
                >
                  {maxed ? (
                    'Maxed'
                  ) : (
                    <>
                      <CoinIcon className="h-3.5 w-3.5" />
                      {cost}
                    </>
                  )}
                </span>
                <RarityBadge rarity={def.rarity} small />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Skills in the Armory: priciest (rarest) first. */
const ARMORY_ORDER = [...WEAPON_IDS].sort(
  (a, b) =>
    RARITIES.indexOf(WEAPONS[b].rarity) - RARITIES.indexOf(WEAPONS[a].rarity) ||
    WEAPONS[a].name.localeCompare(WEAPONS[b].name),
);

/** Buy skills and weapons for the start of every run, and raise their starting level. */
function Armory({
  hud,
  onUpgrade,
  onToggle,
}: {
  hud: StickyHud;
  onUpgrade: (id: WeaponId) => void;
  onToggle: (id: WeaponId) => void;
}) {
  const owned = ARMORY_ORDER.filter((id) => (hud.save.armory[id] ?? 0) > 0);
  const taking = owned.filter((id) => !hud.save.benched.includes(id));
  return (
    <div className="w-full">
      <p className="mb-2 text-left text-xs text-white/65">
        Every skill you buy here is yours from the first second of every run, at the level you
        upgraded it to.{' '}
        <span className="font-bold text-white" data-testid="sticky-armory-count">
          {taking.length} of {owned.length}
        </span>{' '}
        bought skills going into fights.
      </p>
      <div className="grid max-h-[46vh] grid-cols-1 gap-1.5 overflow-y-auto pr-1">
        {ARMORY_ORDER.map((id) => {
          const def = WEAPONS[id];
          const level = hud.save.armory[id] ?? 0;
          const maxed = level >= MAX_WEAPON_LEVEL;
          const cost = armoryCost(id, level);
          const afford = hud.save.gold >= cost;
          const benched = hud.save.benched.includes(id);
          const color = RARITY_INFO[def.rarity].color;
          return (
            <div
              key={id}
              className={`flex items-center gap-2 rounded-xl border bg-white/5 p-1.5 text-left ${level > 0 && benched ? 'opacity-55' : ''}`}
              style={{ borderColor: `${color}${level > 0 ? 'aa' : '44'}` }}
              data-testid="sticky-armory-item"
            >
              <span
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg"
                style={{ background: `${color}2e`, color }}
              >
                <GameIcon name={def.icon} className="h-5 w-5" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-extrabold text-white">{def.name}</span>
                <span className="mt-0.5 flex items-center gap-1.5">
                  <RarityBadge rarity={def.rarity} small />
                  <span className="flex gap-0.5" aria-label={`Starting level ${level}`}>
                    {Array.from({ length: MAX_WEAPON_LEVEL }, (_, i) => (
                      <span
                        key={i}
                        className="h-1.5 w-3 rounded-sm"
                        style={{ background: i < level ? color : 'rgba(255,255,255,0.15)' }}
                      />
                    ))}
                  </span>
                  <span className="hidden truncate text-[10px] text-white/50 sm:inline">
                    {level > 0 ? `Starts at level ${level}` : def.blurb}
                  </span>
                </span>
              </span>
              {level > 0 ? (
                <button
                  type="button"
                  onClick={() => onToggle(id)}
                  aria-pressed={!benched}
                  aria-label={
                    benched ? `Take ${def.name} into runs` : `Leave ${def.name} out of runs`
                  }
                  title={benched ? 'Left out of runs' : 'Going into runs'}
                  className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border ${benched ? 'border-white/25 text-white/40' : 'border-[#7dffb2] bg-[#7dffb2]/20 text-[#7dffb2]'}`}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
              <button
                type="button"
                disabled={maxed || !afford}
                onClick={() => onUpgrade(id)}
                aria-label={level > 0 ? `Upgrade ${def.name}` : `Buy ${def.name}`}
                className={`flex min-w-[4.6rem] shrink-0 flex-col items-center rounded-lg px-1.5 py-1 text-[10px] font-black uppercase disabled:opacity-60 ${maxed ? 'text-[#7dffb2]' : afford ? 'bg-[#ffd84d]/15 text-[#ffd84d] enabled:hover:bg-[#ffd84d]/25' : 'text-white/45'}`}
              >
                {maxed ? (
                  'Maxed'
                ) : (
                  <>
                    <span>{level > 0 ? `Lv ${level + 1}` : 'Buy'}</span>
                    <span className="flex items-center gap-0.5 text-xs">
                      <CoinIcon className="h-3 w-3" />
                      {cost}
                    </span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A costume on a little animated fighter, drawn with the game's own renderer. */
function CostumePreview({ id, held, player }: { id: CostumeId; held: WeaponId; player: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const r = new StickyRenderer(ctx);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 64;
    const h = canvas.clientHeight || 76;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    r.resize(w, h, dpr);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const start = performance.now();
    const draw = (now: number) => {
      r.drawPortrait(costumeLook(id, player), held, (now - start) / 1000);
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [id, held, player]);
  return <canvas ref={ref} className="h-[76px] w-16" aria-hidden="true" />;
}

/** Costumes for the fighter: buy once, wear any time. */
function Wardrobe({
  hud,
  who,
  onWear,
}: {
  hud: StickyHud;
  who: number;
  onWear: (id: CostumeId) => void;
}) {
  return (
    <div className="grid w-full grid-cols-3 gap-1.5 sm:grid-cols-5">
      {COSTUME_IDS.map((id) => {
        const def = COSTUMES[id];
        const owned = hud.save.costumes.includes(id);
        const wearing = (who === 1 ? hud.save.costume2 : hud.save.costume) === id;
        const afford = hud.save.gold >= def.cost;
        const color = RARITY_INFO[def.rarity].color;
        return (
          <button
            key={id}
            type="button"
            disabled={!owned && !afford}
            onClick={() => onWear(id)}
            aria-pressed={wearing}
            aria-label={owned ? `Wear ${def.name}` : `Buy ${def.name} costume`}
            title={def.blurb}
            className={`flex flex-col items-center gap-0.5 rounded-xl border-2 bg-white/5 p-1.5 transition-colors enabled:hover:bg-white/10 ${!owned && !afford ? 'opacity-50' : ''}`}
            style={{
              borderColor: wearing ? '#7dffb2' : `${color}66`,
              boxShadow: wearing ? '0 0 14px rgba(125,255,178,0.35)' : undefined,
            }}
            data-testid="sticky-costume"
          >
            <CostumePreview
              id={id}
              held={who === 1 ? hud.save.starter2 : hud.save.starter}
              player={who}
            />
            <span className="text-center text-[11px] leading-tight font-extrabold text-white">
              {def.name}
            </span>
            <RarityBadge rarity={def.rarity} small />
            <span
              className={`flex items-center gap-0.5 text-[11px] font-black ${wearing ? 'text-[#7dffb2]' : owned ? 'text-white/70' : afford ? 'text-[#ffd84d]' : 'text-white/45'}`}
            >
              {wearing ? (
                'Wearing'
              ) : owned ? (
                'Wear'
              ) : (
                <>
                  <CoinIcon className="h-3 w-3" />
                  {def.cost}
                </>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

type ShopTab = 'forge' | 'armory' | 'wardrobe';

/** Where gold is spent between runs: Forge upgrades, Armory skills and Wardrobe costumes. */
function Shop({
  hud,
  game,
  who,
  onWho,
}: {
  hud: StickyHud;
  game: () => StickyGame | null;
  who: number;
  onWho: (who: number) => void;
}) {
  const forgeDone = FORGE_IDS.every((id) => hud.save.forge[id] >= FORGE[id].max);
  const [tab, setTab] = useState<ShopTab>(forgeDone ? 'armory' : 'forge');
  const tabs: { id: ShopTab; label: string; icon: typeof Swords }[] = [
    { id: 'forge', label: 'Forge', icon: Hammer },
    { id: 'armory', label: 'Armory', icon: Sword },
    { id: 'wardrobe', label: 'Wardrobe', icon: Shirt },
  ];
  return (
    <div className="w-full" data-testid="sticky-shop">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex gap-1 rounded-full bg-black/40 p-1" role="tablist">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black sm:text-sm ${tab === id ? 'bg-[#ffd84d] text-[#3a2400]' : 'text-white/70 hover:text-white'}`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <span
          className="flex items-center gap-1 rounded-full bg-black/40 px-3 py-0.5 text-sm font-extrabold text-[#ffd84d]"
          data-testid="sticky-bank"
        >
          <CoinIcon />
          {hud.save.gold}
        </span>
      </div>
      {tab === 'forge' ? <Forge hud={hud} onBuy={(id) => game()?.buy(id)} /> : null}
      {tab === 'armory' ? (
        <Armory
          hud={hud}
          onUpgrade={(id) => game()?.upgradeSkill(id)}
          onToggle={(id) => game()?.toggleSkill(id)}
        />
      ) : null}
      {tab === 'wardrobe' ? (
        <>
          {hud.save.players === 2 ? (
            <div className="mb-2 flex justify-center">
              <WhoTabs who={who} onWho={onWho} label="Dressing" />
            </div>
          ) : null}
          <Wardrobe hud={hud} who={who} onWear={(id) => game()?.wear(id, who)} />
        </>
      ) : null}
    </div>
  );
}

const MODE_ICONS: Record<Difficulty, typeof Swords> = {
  easy: Feather,
  normal: Swords,
  difficult: Flame,
  hell: Skull,
};

/** Easy, Normal, Difficult or Hell, with the gold each pays; also shows that mode's best. */
function ModePicker({ hud, onPick }: { hud: StickyHud; onPick: (d: Difficulty) => void }) {
  const picked = hud.save.difficulty;
  const info = DIFFICULTY_INFO[picked];
  const coop = hud.save.players === 2;
  const best = (coop ? hud.save.bestCoop : hud.save.best)[picked];
  return (
    <div className="w-full" data-testid="sticky-modes">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Mode">
        {DIFFICULTIES.map((d) => {
          const m = DIFFICULTY_INFO[d];
          const Icon = MODE_ICONS[d];
          const on = d === picked;
          return (
            <button
              key={d}
              type="button"
              onClick={() => onPick(d)}
              aria-pressed={on}
              aria-label={`${m.label} mode, gold ×${m.gold}`}
              className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-2 py-2 transition-colors"
              style={{
                borderColor: on ? m.color : 'rgba(255,255,255,0.1)',
                background: on ? `${m.color}24` : 'rgba(255,255,255,0.04)',
                boxShadow: on ? `0 0 18px ${m.color}55` : 'none',
              }}
            >
              <Icon className="h-5 w-5" style={{ color: m.color }} aria-hidden="true" />
              <span className="font-display text-sm font-extrabold text-white">{m.label}</span>
              <span className="flex items-center gap-1 text-[11px] font-bold text-[#ffd84d]">
                <CoinIcon className="h-3 w-3" />×{m.gold}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-white/60">
        <span className="font-bold" style={{ color: info.color }}>
          {info.label}:
        </span>{' '}
        {info.blurb} Enemies have ×{info.enemyHp} health and hit ×{info.enemyDamage} as hard; you
        bank ×{info.gold} gold.
        {best.time > 0
          ? ` Best ${coop ? 'together' : 'here'}: ${formatTime(best.time)} · ${best.kills} kills.`
          : ''}
      </p>
    </div>
  );
}

/** One fighter, or two sharing this device. */
function PlayersPicker({ hud, onPick }: { hud: StickyHud; onPick: (n: 1 | 2) => void }) {
  const options = [
    { n: 1 as const, label: '1 Player', icon: User },
    { n: 2 as const, label: '2 Players', icon: Users },
  ];
  return (
    <div
      className="flex rounded-full bg-black/40 p-1"
      role="group"
      aria-label="Players"
      data-testid="sticky-players"
    >
      {options.map(({ n, label, icon: Icon }) => {
        const on = hud.save.players === n;
        return (
          <button
            key={n}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(n)}
            className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-black transition-colors ${on ? 'bg-[#ffd84d] text-[#3a2400]' : 'text-white/70 hover:text-white'}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** A small "P1" / "P2" badge in the player's colour. */
function PlayerBadge({ player }: { player: number }) {
  return (
    <span
      className="shrink-0 rounded-full px-1.5 text-[11px] leading-4 font-black text-black"
      style={{ background: PLAYER_COLORS[player] }}
    >
      P{player + 1}
    </span>
  );
}

/** Co-op: which player the weapon and costume choices are for. */
function WhoTabs({
  who,
  onWho,
  label,
}: {
  who: number;
  onWho: (who: number) => void;
  label: string;
}) {
  return (
    <div className="flex gap-1 rounded-full bg-black/40 p-0.5" role="group" aria-label={label}>
      {PLAYER_COLORS.map((color, i) => (
        <button
          key={color}
          type="button"
          aria-pressed={who === i}
          onClick={() => onWho(i)}
          className="rounded-full px-3 py-0.5 text-xs font-black transition-colors"
          style={who === i ? { background: color, color: '#000' } : { color }}
        >
          Player {i + 1}
        </button>
      ))}
    </div>
  );
}

/** Pick the melee weapon to start each run with. */
function StarterPicker({
  hud,
  who,
  onWho,
  onPick,
}: {
  hud: StickyHud;
  who: number;
  onWho: (who: number) => void;
  onPick: (id: WeaponId) => void;
}) {
  const picked = who === 1 ? hud.save.starter2 : hud.save.starter;
  return (
    <div className="w-full" data-testid="sticky-starters">
      <div className="mb-1.5 flex items-center justify-center gap-2 text-[11px] font-bold tracking-wide text-white/60 uppercase">
        Starting weapon
        {hud.save.players === 2 ? (
          <WhoTabs who={who} onWho={onWho} label="Starting weapon for" />
        ) : null}
      </div>
      <div
        className="grid grid-cols-4 gap-1.5 sm:grid-cols-7"
        role="group"
        aria-label="Starting weapon"
      >
        {STARTERS.map((id) => {
          const w = WEAPONS[id];
          const on = picked === id;
          const color = RARITY_INFO[w.rarity].color;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onPick(id)}
              aria-pressed={on}
              aria-label={`Start with ${w.name}`}
              title={w.blurb}
              className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-1 py-1.5 transition-colors"
              style={{
                borderColor: on ? '#ff4fa3' : 'rgba(255,255,255,0.1)',
                background: on ? 'rgba(255,79,163,0.16)' : 'rgba(255,255,255,0.04)',
                boxShadow: on ? '0 0 16px rgba(255,79,163,0.45)' : 'none',
              }}
            >
              <GameIcon name={w.icon} className="h-5 w-5" style={{ color }} aria-hidden="true" />
              <span className="text-[10px] leading-tight font-bold text-white">{w.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The skills a fighter has, with their levels; `small` shows the level as a number. */
function SkillChips({ weapons, small }: { weapons: FighterHud['weapons']; small?: boolean }) {
  // Half a screen has room for a couple of rows; the rest are counted.
  const shown = small && weapons.length > 10 ? weapons.slice(0, 9) : weapons;
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((w) => {
        const color = CATEGORY_INFO[WEAPONS[w.id].category].color;
        const rarity = RARITY_INFO[WEAPONS[w.id].rarity].color;
        return (
          <div
            key={w.id}
            className={`flex items-center rounded-lg border border-white/20 bg-black/45 py-0.5 backdrop-blur ${small ? 'gap-0.5 px-1' : 'gap-1 px-1.5'}`}
            title={WEAPONS[w.id].name}
            style={{ borderColor: `${rarity}aa`, boxShadow: `0 0 10px ${rarity}55` }}
          >
            <GameIcon
              name={WEAPONS[w.id].icon}
              className="h-3.5 w-3.5 text-white"
              style={{ color }}
            />
            {small ? (
              <span className="text-[10px] leading-none font-black text-white">{w.level}</span>
            ) : (
              <span className="flex gap-px">
                {Array.from({ length: MAX_WEAPON_LEVEL }, (_, i) => (
                  <span
                    key={i}
                    className="h-2.5 w-1 rounded-sm"
                    style={{ background: i < w.level ? color : 'rgba(255,255,255,0.18)' }}
                  />
                ))}
              </span>
            )}
          </div>
        );
      })}
      {shown.length < weapons.length ? (
        <span className="rounded-lg bg-black/45 px-1.5 py-0.5 text-[10px] font-black text-white/80">
          +{weapons.length - shown.length}
        </span>
      ) : null}
    </div>
  );
}

function BarrierPill({ f }: { f: FighterHud }) {
  if (f.barrierMax <= 0) return null;
  return (
    <Pill testId="sticky-barrier">
      <ShieldPlus
        className={`h-4 w-4 ${f.barrier > 0 ? 'text-[#7fe9ff]' : 'text-white/30'}`}
        aria-label="Barrier"
      />
      {f.barrier}/{f.barrierMax}
    </Pill>
  );
}

/** Co-op: one player's half of the top bar. */
function FighterPanel({ f, player }: { f: FighterHud; player: number }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <PlayerBadge player={player} />
        <div className="min-w-0 flex-1">
          <Bar
            value={f.down ? f.revive : f.hp}
            max={f.down ? 1 : f.maxHp}
            from={f.down ? '#2fbf71' : (PLAYER_COLORS[player] ?? '#ff3b6b')}
            to={f.down ? '#7dffb2' : player === 0 ? '#ff9ccb' : '#a8e2ff'}
            label={
              f.down ? (
                'DOWN: STAND CLOSE TO HELP'
              ) : (
                <>
                  <Heart className="h-3 w-3 fill-current" aria-hidden="true" />
                  {Math.ceil(f.hp)} / {Math.round(f.maxHp)}
                </>
              )
            }
            testId={player === 0 ? 'sticky-hp' : 'sticky-hp-2'}
          />
        </div>
        {f.barrierMax > 0 ? (
          <span className="flex items-center gap-0.5 text-[11px] font-black text-white">
            <ShieldPlus
              className={`h-3.5 w-3.5 ${f.barrier > 0 ? 'text-[#7fe9ff]' : 'text-white/30'}`}
              aria-label="Barrier"
            />
            {f.barrier}
          </span>
        ) : null}
      </div>
      <SkillChips weapons={f.weapons} small />
    </div>
  );
}

function DashButton({
  f,
  color,
  label,
  side,
  onDash,
}: {
  f: FighterHud;
  color: string;
  label: string;
  side: 'left-4' | 'right-4';
  onDash: () => void;
}) {
  return (
    <button
      type="button"
      onPointerDown={(e) => {
        e.stopPropagation();
        onDash();
      }}
      aria-label={label}
      className={`absolute ${side} z-10 grid h-20 w-20 place-items-center rounded-full border-4 border-white/40 font-display text-sm font-extrabold text-white uppercase sm:h-16 sm:w-16`}
      style={{
        bottom: 'calc(env(safe-area-inset-bottom) + 1.5rem)',
        background: `conic-gradient(${color} ${f.dash * 360}deg, rgba(0,0,0,0.45) 0deg)`,
        opacity: f.down ? 0.3 : f.dash >= 1 ? 1 : 0.7,
      }}
    >
      <span className="grid h-full w-full place-items-center rounded-full bg-black/70">Dash</span>
    </button>
  );
}

function Overlay({ children }: { children: ReactNode }) {
  return (
    <div className="safe-area absolute inset-0 z-20 grid place-items-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm">
      <div className="sticky-pop flex w-full max-w-xl flex-col items-center gap-4 rounded-3xl border border-[#ff4fa3]/25 bg-gradient-to-b from-[#16151b]/95 to-[#08080a]/95 p-5 text-center shadow-[0_0_60px_rgba(255,79,163,0.18)] sm:p-7">
        {children}
      </div>
    </div>
  );
}

/** Sections of the full skill list, in the order shown. */
const ALL_SECTIONS: { title: string; test: (c: Choice) => boolean }[] = [
  { title: 'Upgrade your skills', test: (c) => c.type === 'weapon' && !c.isNew },
  { title: 'New skills', test: (c) => c.type === 'weapon' && c.isNew },
  { title: 'Stats', test: (c) => c.type === 'stat' },
  { title: 'Boosters', test: (c) => c.type === 'boost' },
];

/** Every skill on offer, to pick any one instead of the three random cards. */
function AllSkills({ choices, onPick }: { choices: Choice[]; onPick: (c: Choice) => void }) {
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();
  const shown = choices.filter((c) => !q || choiceView(c).title.toLowerCase().includes(q));
  return (
    <div className="flex w-full flex-col gap-2 text-left" data-testid="sticky-all-skills">
      <input
        type="search"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={`Search ${choices.length} skills…`}
        aria-label="Search skills"
        className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white outline-none placeholder:text-white/40 focus:border-[#ff4fa3]"
      />
      <div className="max-h-[55vh] overflow-y-auto pr-1">
        {ALL_SECTIONS.map((sec) => {
          const items = shown
            .filter(sec.test)
            .sort(
              (a, b) =>
                RARITIES.indexOf(choiceView(b).rarity) - RARITIES.indexOf(choiceView(a).rarity),
            );
          if (items.length === 0) return null;
          return (
            <div key={sec.title} className="mb-3">
              <div className="mb-1.5 text-[11px] font-black tracking-wide text-white/55 uppercase">
                {sec.title} · {items.length}
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {items.map((c) => {
                  const v = choiceView(c);
                  return (
                    <button
                      key={`${c.type}-${'id' in c ? c.id : ''}`}
                      type="button"
                      onClick={() => onPick(c)}
                      aria-label={`Take ${v.title}`}
                      className="flex items-center gap-2 rounded-xl border bg-black/30 p-2 text-left transition-colors hover:bg-white/10"
                      style={{ borderColor: `${RARITY_INFO[v.rarity].color}66` }}
                      data-testid="sticky-any-skill"
                    >
                      <span
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg"
                        style={{
                          background: `${RARITY_INFO[v.rarity].color}2e`,
                          color: RARITY_INFO[v.rarity].color,
                        }}
                      >
                        <ChoiceIcon icon={v.icon} className="h-5 w-5" />
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="flex flex-wrap items-center gap-1">
                          <RarityBadge rarity={v.rarity} small />
                          <span className="text-sm font-extrabold text-white">{v.title}</span>
                          {v.tags.map((t) => (
                            <TagChip key={t} tag={t} />
                          ))}
                        </span>
                        <span
                          className="text-[10px] font-bold uppercase"
                          style={{ color: v.color }}
                        >
                          {v.tag}
                        </span>
                        <span className="line-clamp-2 text-[11px] leading-tight text-white/65">
                          {v.text}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        {shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-white/50">No skill matches “{filter}”.</p>
        ) : null}
      </div>
    </div>
  );
}

export default function StickyScreen() {
  const goTo = useApp((s) => s.goTo);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<StickyGame | null>(null);
  const [hud, setHud] = useState<StickyHud | null>(null);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  /** The "leave this fight?" question is open; `resume` if it paused a running fight. */
  const [quitAsk, setQuitAsk] = useState<{ resume: boolean } | null>(null);
  /** The level-up screen shows every skill instead of three cards. */
  const [showAll, setShowAll] = useState(false);
  /** Co-op: whose weapon and costume the menu is choosing. */
  const [whoPicked, setWho] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const game = new StickyGame(canvas, setHud);
    gameRef.current = game;
    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  // 1/2/3 pick a level-up card, Enter claims treasure.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const g = gameRef.current;
      if (!g || !hud) return;
      if (hud.phase === 'levelup' && ['1', '2', '3'].includes(e.key)) g.choose(Number(e.key) - 1);
      if (hud.phase === 'treasure' && e.key === 'Enter') g.claimTreasure();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud]);

  const game = () => gameRef.current;
  /** The only fighter, when playing alone. */
  const solo = hud?.fighters.length === 1 ? hud.fighters[0] : undefined;
  const pair = hud?.save.players === 2;
  const who = pair ? whoPicked : 0;
  const inRun = hud && hud.phase !== 'ready' && hud.phase !== 'over' && hud.phase !== 'dying';

  const askQuit = () => {
    const g = game();
    if (!g?.inRun()) {
      goTo('menu');
      return;
    }
    setQuitAsk({ resume: g.pause() });
  };
  const keepFighting = () => {
    if (quitAsk?.resume) game()?.togglePause();
    setQuitAsk(null);
  };

  return (
    <div className="relative h-full overflow-hidden bg-black" data-testid="sticky-screen">
      <div className="absolute inset-0">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          className="block h-full w-full touch-none outline-none"
          aria-label="Sticky Fight arena. Move with WASD or the arrow keys, or drag anywhere on touch screens. Space dashes. With two players, player 1 has WASD and Space, player 2 has the arrow keys and Enter, and on touch screens each has half of the screen. Your weapons attack on their own."
          data-testid="sticky-canvas"
        />
      </div>

      {inRun ? (
        <div className="safe-area pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-1.5 p-2 sm:p-3">
          <div className="flex items-center gap-2">
            <div className="pointer-events-auto flex gap-1.5">
              <button
                type="button"
                onClick={askQuit}
                aria-label="Back to games"
                className="grid h-9 w-9 place-items-center rounded-full bg-black/45 text-white backdrop-blur"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => game()?.togglePause()}
                aria-label={hud.phase === 'paused' ? 'Resume' : 'Pause'}
                className="grid h-9 w-9 place-items-center rounded-full bg-black/45 text-white backdrop-blur"
              >
                {hud.phase === 'paused' ? (
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                ) : (
                  <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                )}
              </button>
            </div>
            <div className="flex flex-1 justify-center">
              <span
                className="mr-1.5 hidden items-center rounded-full border px-2 text-[11px] font-black tracking-wide uppercase sm:flex"
                style={{
                  color: DIFFICULTY_INFO[hud.difficulty].color,
                  borderColor: `${DIFFICULTY_INFO[hud.difficulty].color}88`,
                }}
                data-testid="sticky-mode"
              >
                {DIFFICULTY_INFO[hud.difficulty].label}
              </span>
              <Pill testId="sticky-time">
                <Timer className="h-4 w-4" aria-hidden="true" />
                {formatTime(hud.time)}
              </Pill>
            </div>
            {solo ? <BarrierPill f={solo} /> : null}
            <Pill testId="sticky-kills">
              <Skull className="h-4 w-4" aria-label="Kills" />
              {hud.kills}
            </Pill>
            <Pill>
              <CoinIcon />
              {hud.gold}
            </Pill>
          </div>
          {solo ? (
            <Bar
              value={solo.hp}
              max={solo.maxHp}
              from="#ff3b6b"
              to="#ff8fb0"
              label={
                <>
                  <Heart className="h-3 w-3 fill-current" aria-hidden="true" />
                  {Math.ceil(solo.hp)} / {Math.round(solo.maxHp)}
                </>
              }
              testId="sticky-hp"
            />
          ) : null}
          <Bar
            value={hud.xp}
            max={hud.xpNeeded}
            from="#3be8ff"
            to="#b15cff"
            label={`LEVEL ${hud.level}`}
            testId="sticky-level"
          />
          {solo ? (
            <SkillChips weapons={solo.weapons} />
          ) : (
            <div className="flex gap-3">
              {hud.fighters.map((f, i) => (
                <FighterPanel key={i} f={f} player={i} />
              ))}
            </div>
          )}
          {hud.boss !== null ? (
            <div className="mx-auto w-full max-w-md">
              <Bar
                value={hud.boss}
                max={1}
                from="#ff2e97"
                to="#ffd84d"
                label={
                  <>
                    <Crown className="h-3 w-3 fill-current" aria-hidden="true" />
                    WARLORD
                  </>
                }
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {hud?.phase === 'playing' && solo ? (
        <DashButton
          f={solo}
          color="#5fe8ff"
          label="Dash"
          side="right-4"
          onDash={() => game()?.dash()}
        />
      ) : null}
      {/* On a keyboard both players have dash keys, so co-op shows buttons on touch only. */}
      {hud?.phase === 'playing' && !solo && touch
        ? hud.fighters.map((f, i) => (
            <DashButton
              key={i}
              f={f}
              color={PLAYER_COLORS[i] ?? '#5fe8ff'}
              label={`Player ${i + 1} dash`}
              side={i === 0 ? 'left-4' : 'right-4'}
              onDash={() => game()?.dash(i)}
            />
          ))
        : null}

      {hud?.phase === 'dying' ? (
        <div
          className="safe-area pointer-events-none absolute inset-x-0 top-[12%] z-20 flex flex-col items-center gap-1 text-center"
          data-testid="sticky-dying"
        >
          <div className="sticky-ko font-display text-7xl font-black text-white drop-shadow-[0_0_24px_rgba(255,45,85,0.9)] sm:text-8xl">
            K.O.
          </div>
          <div
            className="sticky-ko-cause rounded-full bg-black/60 px-4 py-1 font-display text-lg font-extrabold sm:text-2xl"
            style={{ color: hud.killerColor }}
            data-testid="sticky-killer-live"
          >
            {hud.killer}
          </div>
        </div>
      ) : null}
      {hud?.phase === 'dying' ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-[3%] z-20 text-center text-xs font-black tracking-[0.5em] text-white/70 uppercase">
          Slow motion
        </div>
      ) : null}

      {hud?.phase === 'ready' ? (
        <Overlay>
          <GameLogo id="sticky-fight" className="h-16 w-16 drop-shadow-xl" />
          <h1 className="sticky-title -mt-2 font-display text-5xl font-black tracking-tight sm:text-6xl">
            Sticky Fight
          </h1>
          <p className="max-w-md text-sm text-white/80">
            Fight an endless horde, alone or with a friend. Your weapons strike on their own — keep
            moving, grab glowing energy to level up, and crack open treasure chests for ancient
            blades, modern guns, magic and supernatural powers. No time limit: how long can you
            last?
          </p>
          <PlayersPicker hud={hud} onPick={(n) => game()?.setPlayers(n)} />
          <ModePicker hud={hud} onPick={(d) => game()?.setDifficulty(d)} />
          <StarterPicker
            hud={hud}
            who={who}
            onWho={setWho}
            onPick={(id) => game()?.setStarter(id, who)}
          />
          <GlowButton onClick={() => game()?.start()} label="Start fighting" autoFocus={!touch}>
            <Swords className="h-5 w-5" aria-hidden="true" />
            Fight!
          </GlowButton>
          {pair ? (
            <div
              className="grid w-full gap-1.5 text-left text-xs text-white/75 sm:grid-cols-2"
              data-testid="sticky-coop-help"
            >
              {(touch
                ? [
                    'Left half of the screen: drag to move, tap with a second finger to dash',
                    'Right half of the screen: drag to move, tap with a second finger to dash',
                  ]
                : [
                    'WASD or a mouse drag to move, Space to dash',
                    'Arrow keys to move, Enter or right Shift to dash',
                  ]
              ).map((text, i) => (
                <div key={i} className="flex items-center gap-2 rounded-xl bg-white/5 px-2.5 py-2">
                  <PlayerBadge player={i} />
                  {text}
                </div>
              ))}
              <p className="text-center text-white/60 sm:col-span-2">
                Bigger, tougher hordes for two. If your partner falls, stand by them for a moment to
                get them back up. The fight ends when you are both down.
                {touch ? ' Turn your phone sideways for more room.' : ''}
              </p>
            </div>
          ) : null}
          <p className={`text-xs text-white/60 ${pair ? 'hidden' : ''}`}>
            {touch
              ? 'Drag anywhere to move. Tap with a second finger (or the Dash button) to dash.'
              : 'Move with WASD, arrows or a mouse drag · Space or right-click to dash · Esc to pause'}
          </p>
          <div
            className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-white/50"
            aria-label="Classes of weapons and powers, from common to rarest"
          >
            <span>Classes:</span>
            {RARITIES.map((r) => (
              <RarityBadge key={r} rarity={r} small />
            ))}
          </div>
          <div
            className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-white/50"
            aria-label="Kinds of skills"
          >
            {(Object.keys(SKILL_TAG_INFO) as SkillTag[]).map((t) => (
              <span key={t} className="flex items-center gap-1">
                <TagChip tag={t} />
                {SKILL_TAG_INFO[t].title.split(':')[0]}
              </span>
            ))}
          </div>
          <Shop hud={hud} game={game} who={who} onWho={setWho} />
          <button
            type="button"
            className="text-sm text-white/60 underline"
            onClick={() => goTo('menu')}
          >
            Back to games
          </button>
        </Overlay>
      ) : null}

      {hud?.phase === 'paused' && !quitAsk ? (
        <Overlay>
          <h2 className="font-display text-4xl font-black text-white">Paused</h2>
          <div className="flex flex-wrap justify-center gap-3">
            <GlowButton onClick={() => game()?.togglePause()} tone="cyan" autoFocus={!touch}>
              Resume
            </GlowButton>
            <GlowButton onClick={() => setQuitAsk({ resume: false })} tone="plain">
              Quit
            </GlowButton>
          </div>
        </Overlay>
      ) : null}

      {quitAsk && hud && inRun ? (
        <Overlay>
          <h2 className="font-display text-3xl font-black text-white sm:text-4xl">
            Leave this fight?
          </h2>
          <p className="-mt-2 text-sm text-white/70">Save what you earned before you go?</p>
          <div
            className="grid w-full grid-cols-3 gap-2 text-center"
            data-testid="sticky-quit-summary"
          >
            <div className="rounded-2xl border border-[#ffd84d]/40 bg-[#ffd84d]/10 p-2.5">
              <div className="flex items-center justify-center gap-1 font-display text-2xl font-black text-[#ffd84d]">
                <CoinIcon className="h-5 w-5" />
                <span data-testid="sticky-quit-gold">{hud.runValue}</span>
              </div>
              <div className="text-[11px] font-bold text-white/60 uppercase">Gold</div>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/5 p-2.5">
              <div className="flex items-center justify-center gap-1 font-display text-2xl font-black text-white">
                <Skull className="h-5 w-5 text-[#ff6b9a]" aria-hidden="true" />
                <span data-testid="sticky-quit-kills">{hud.kills}</span>
              </div>
              <div className="text-[11px] font-bold text-white/60 uppercase">Kills</div>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/5 p-2.5">
              <div className="flex items-center justify-center gap-1 font-display text-2xl font-black text-white">
                <Timer className="h-5 w-5 text-[#7fe9ff]" aria-hidden="true" />
                {formatTime(hud.time)}
              </div>
              <div className="text-[11px] font-bold text-white/60 uppercase">Level {hud.level}</div>
            </div>
          </div>
          <p className="text-xs text-white/55">
            Saving banks the gold for the Forge and keeps your best time and kills for{' '}
            {DIFFICULTY_INFO[hud.difficulty].label} mode.
          </p>
          <div className="flex w-full flex-col gap-2.5">
            <GlowButton
              onClick={() => {
                game()?.saveAndQuit();
                setQuitAsk(null);
                goTo('menu');
              }}
              autoFocus={!touch}
            >
              Save &amp; quit
            </GlowButton>
            <GlowButton
              onClick={() => {
                game()?.discardRun();
                setQuitAsk(null);
                goTo('menu');
              }}
              tone="plain"
            >
              Quit without saving
            </GlowButton>
            <button
              type="button"
              className="text-sm text-white/70 underline"
              onClick={keepFighting}
            >
              Keep fighting
            </button>
          </div>
        </Overlay>
      ) : null}

      {hud?.phase === 'levelup' && hud.choices ? (
        <Overlay>
          <h2 className="sticky-title font-display text-4xl font-black sm:text-5xl">Level up!</h2>
          {solo ? null : (
            <div
              className="-my-1 rounded-full px-5 py-1 font-display text-lg font-black text-black"
              style={{ background: PLAYER_COLORS[hud.choosing] }}
              data-testid="sticky-choosing"
            >
              Player {hud.choosing + 1}, your pick
            </div>
          )}
          <p className="-mt-2 text-sm text-white/70">
            {showAll ? 'Pick any skill you want' : 'Choose one power-up'}
          </p>
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="-mt-1 rounded-full border border-[#ff4fa3]/60 bg-[#ff4fa3]/15 px-4 py-1.5 text-xs font-black tracking-wide text-white uppercase"
            data-testid="sticky-show-all"
          >
            {showAll ? 'Back to 3 picks' : `Show all skills (${hud.allChoices?.length ?? 0})`}
          </button>
          {showAll && hud.allChoices ? (
            <AllSkills
              key={hud.choosing}
              choices={hud.allChoices}
              onPick={(c) => {
                game()?.chooseAny(c);
              }}
            />
          ) : null}
          <div className={`grid w-full gap-2.5 ${showAll ? 'hidden' : ''}`}>
            {hud.choices.map((c, i) => {
              const v = choiceView(c);
              return (
                <button
                  key={`${c.type}-${'id' in c ? c.id : i}`}
                  type="button"
                  onClick={() => game()?.choose(i)}
                  className={`group relative flex items-center gap-3 overflow-hidden rounded-2xl border-2 bg-black/30 p-3 text-left transition-transform hover:scale-[1.02] active:scale-[0.98] ${v.rarity === 'legendary' ? 'rarity-card-legendary' : ''}`}
                  style={rarityFrame(v.rarity)}
                  data-testid="sticky-choice"
                  data-rarity={v.rarity}
                >
                  <span
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-xl"
                    style={{
                      background: `${RARITY_INFO[v.rarity].color}2e`,
                      color: RARITY_INFO[v.rarity].color,
                    }}
                  >
                    <ChoiceIcon icon={v.icon} className="h-6 w-6" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <RarityBadge rarity={v.rarity} />
                      <span className="font-display text-base font-extrabold text-white">
                        {v.title}
                      </span>
                      {v.tags.map((t) => (
                        <TagChip key={t} tag={t} />
                      ))}
                      {v.isNew ? (
                        <span className="rounded-full bg-[#ffd84d] px-1.5 text-[10px] font-black text-[#5a2a00]">
                          NEW!
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[11px] font-bold uppercase" style={{ color: v.color }}>
                      {v.tag}
                    </span>
                    <span className="text-xs text-white/75">{v.text}</span>
                  </span>
                  <span className="ml-auto hidden text-xs text-white/40 sm:block">{i + 1}</span>
                </button>
              );
            })}
          </div>
        </Overlay>
      ) : null}

      {hud?.phase === 'treasure' && hud.treasure ? (
        <Overlay>
          <div className="sticky-chest grid h-20 w-20 place-items-center rounded-2xl bg-gradient-to-b from-[#ffe14d] to-[#ff9a1f] shadow-[0_0_40px_rgba(255,190,60,0.6)]">
            {hud.treasure.boss ? (
              <Crown className="h-11 w-11 text-[#5a2a00]" aria-hidden="true" />
            ) : (
              <Gift className="h-11 w-11 text-[#5a2a00]" aria-hidden="true" />
            )}
          </div>
          <h2 className="sticky-title font-display text-4xl font-black">
            {hud.treasure.boss ? 'Legendary treasure!' : 'Treasure!'}
          </h2>
          <div className="grid w-full gap-2">
            {hud.treasure.rewards.map((c, i) => {
              const v = choiceView(c);
              return (
                <div
                  key={i}
                  className={`relative flex items-center gap-3 overflow-hidden rounded-2xl border-2 bg-black/30 p-3 text-left ${v.rarity === 'legendary' ? 'rarity-card-legendary' : ''}`}
                  style={rarityFrame(v.rarity, 22)}
                  data-testid="sticky-reward"
                  data-rarity={v.rarity}
                >
                  <span
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-xl"
                    style={{
                      background: `${RARITY_INFO[v.rarity].color}2e`,
                      color: RARITY_INFO[v.rarity].color,
                    }}
                  >
                    <ChoiceIcon icon={v.icon} className="h-7 w-7" />
                  </span>
                  <span className="flex flex-col">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <RarityBadge rarity={v.rarity} />
                      {solo ? null : <PlayerBadge player={hud.treasure!.owners[i]!} />}
                      <span className="font-display font-extrabold text-white">{v.title}</span>
                      {v.tags.map((t) => (
                        <TagChip key={t} tag={t} />
                      ))}
                    </span>
                    <span className="text-[11px] font-bold uppercase" style={{ color: v.color }}>
                      {v.tag}
                    </span>
                    <span className="text-xs text-white/75">{v.text}</span>
                  </span>
                </div>
              );
            })}
          </div>
          <p className="font-extrabold text-[#ffd84d]">+{hud.treasure.gold} gold</p>
          <GlowButton onClick={() => game()?.claimTreasure()} autoFocus={!touch}>
            Claim
          </GlowButton>
        </Overlay>
      ) : null}

      {hud?.phase === 'over' ? (
        <Overlay>
          {hud.newBest ? (
            <Trophy
              className="h-12 w-12 text-[#ffd84d] drop-shadow-[0_0_18px_rgba(255,216,77,0.7)]"
              aria-hidden="true"
            />
          ) : null}
          <h2 className="font-display text-4xl font-black text-white">
            {hud.newBest ? 'New record!' : solo ? 'You fell!' : 'You both fell!'}
          </h2>
          {hud.killer ? (
            <p
              className="-mt-2 flex items-center gap-1.5 text-sm font-bold"
              style={{ color: hud.killerColor }}
              data-testid="sticky-killer"
            >
              <Skull className="h-4 w-4" aria-hidden="true" />
              {hud.killer}
            </p>
          ) : null}
          <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Survived', formatTime(hud.time)],
              ['Kills', String(hud.kills)],
              ['Level', String(hud.level)],
              ['Gold earned', String(hud.earned)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-black/30 p-2">
                <div className="text-[10px] tracking-wide text-white/60 uppercase">{label}</div>
                <div className="flex items-center justify-center gap-1 font-display text-xl font-extrabold text-white">
                  {label === 'Gold earned' ? <CoinIcon /> : null}
                  {value}
                </div>
              </div>
            ))}
          </div>
          <p className="-mt-1 text-xs text-white/70" data-testid="sticky-mode-reward">
            <span className="font-bold" style={{ color: DIFFICULTY_INFO[hud.difficulty].color }}>
              {DIFFICULTY_INFO[hud.difficulty].label} mode
            </span>{' '}
            · gold ×{DIFFICULTY_INFO[hud.difficulty].gold}
          </p>
          <PlayersPicker hud={hud} onPick={(n) => game()?.setPlayers(n)} />
          <ModePicker hud={hud} onPick={(d) => game()?.setDifficulty(d)} />
          <StarterPicker
            hud={hud}
            who={who}
            onWho={setWho}
            onPick={(id) => game()?.setStarter(id, who)}
          />
          <GlowButton onClick={() => game()?.start()} autoFocus={!touch}>
            Fight again
          </GlowButton>
          <Shop hud={hud} game={game} who={who} onWho={setWho} />
          <button
            type="button"
            className="text-sm text-white/60 underline"
            onClick={() => goTo('menu')}
          >
            Back to games
          </button>
        </Overlay>
      ) : null}
    </div>
  );
}
