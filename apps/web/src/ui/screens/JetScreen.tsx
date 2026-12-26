import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Anchor,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Coins,
  Crosshair,
  Feather,
  Flame,
  Gauge,
  Heart,
  Lock,
  Map as MapIcon,
  Moon,
  Navigation,
  Paintbrush,
  Pause,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  Play,
  Radar,
  Rocket,
  Shield,
  Skull,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Sunrise,
  Sunset,
  Swords,
  CloudLightning,
  TriangleAlert,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  CAMPAIGN_LENGTH,
  JETS,
  MISSILES,
  MODES,
  PAINTS,
  UPGRADES,
  jetDef,
  loadout,
  mission,
  missileDamage,
  missileDef,
  missileUpgradeCost,
  modeDef,
  paintDef,
  upgradeCost,
  type Mode,
  type SkyId,
  type UpgradeId,
} from '../../arcade/jet/content';
import { JetGame, type Hold, type JetHud } from '../../arcade/jet/JetGame';
import { kmh } from '../../arcade/jet/hud';
import { useApp } from '../../state/appStore';
import { GameLogo } from '../components/GameLogo';
import { CoinIcon } from '../components/icons';

type Tab = 'missions' | 'jets' | 'missiles' | 'upgrades' | 'paint';

const TABS: readonly { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: 'missions', label: 'Missions', icon: MapIcon },
  { id: 'jets', label: 'Jets', icon: Plane },
  { id: 'missiles', label: 'Missiles', icon: Rocket },
  { id: 'upgrades', label: 'Upgrades', icon: Wrench },
  { id: 'paint', label: 'Paint', icon: Paintbrush },
];

const UPGRADE_ICONS: Record<UpgradeId, LucideIcon> = {
  engine: Gauge,
  agility: Navigation,
  armor: Shield,
  gun: Crosshair,
  rack: Rocket,
  radar: Radar,
  flares: Sparkles,
  bounty: Coins,
};

const MODE_ICONS: Record<Mode, LucideIcon> = {
  easy: Feather,
  normal: Swords,
  difficult: Flame,
  hell: Skull,
};

const SKY_ICONS: Record<SkyId, LucideIcon> = {
  dusk: Sunset,
  day: Sun,
  dawn: Sunrise,
  storm: CloudLightning,
  night: Moon,
};

const GRADES = {
  perfect: 'Perfect landing',
  good: 'Good landing',
  safe: 'Safe landing',
  auto: 'Autopilot landing',
} as const;

function fmt(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.floor(n));
}

function Ico({ icon: Icon, className = 'h-4 w-4' }: { icon: LucideIcon; className?: string }) {
  return <Icon className={`shrink-0 ${className}`} aria-hidden="true" />;
}

function Price({ cost, afford }: { cost: number; afford: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap ${afford ? 'text-[#ffd84d]' : 'text-white/50'}`}
    >
      <CoinIcon className="h-3.5 w-3.5" />
      {fmt(cost)}
    </span>
  );
}

function Stars({ n, className = 'h-3.5 w-3.5' }: { n: number; className?: string }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${n} of 3 stars`}>
      {[1, 2, 3].map((k) => (
        <Star
          key={k}
          className={`${className} ${k <= n ? 'fill-[#ffc53d] text-[#ffc53d]' : 'text-white/25'}`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function Button({
  children,
  onClick,
  tone = 'orange',
  label,
  autoFocus,
  testId,
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: 'orange' | 'plain';
  label?: string;
  autoFocus?: boolean;
  testId?: string;
}) {
  const tones = {
    orange:
      'bg-gradient-to-b from-[#ffb057] to-[#f0662a] text-[#2a0d00] shadow-[0_5px_0_#8a3208,0_0_26px_rgba(255,145,48,0.35)]',
    plain: 'bg-white/12 text-white shadow-[0_4px_0_rgba(0,0,0,0.35)]',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      autoFocus={autoFocus}
      data-testid={testId}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3 font-brand text-lg font-extrabold tracking-wide transition-transform active:translate-y-1 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

function Overlay({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div
      className="safe-area absolute inset-0 z-30 grid place-items-center overflow-y-auto bg-[#0a0d16]/60 p-3 backdrop-blur-sm"
      data-testid={testId}
    >
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border border-white/15 bg-[#121724]/95 p-5 text-center shadow-[0_20px_60px_rgba(0,0,0,0.55)] sm:p-6">
        {children}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  max,
  text,
}: {
  label: string;
  value: number;
  max: number;
  text: string;
}) {
  return (
    <div className="flex items-center gap-2 text-[11px] font-bold text-white/65">
      <span className="w-14 shrink-0 text-left">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-[#ff9130]"
          style={{ width: `${Math.min(100, (value / max) * 100)}%` }}
        />
      </div>
      <span className="w-16 text-right text-white tabular-nums">{text}</span>
    </div>
  );
}

function Toggle({
  label,
  text,
  on,
  onChange,
}: {
  label: string;
  text: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className="flex w-full items-center gap-3 rounded-2xl bg-white/6 p-3 text-left"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-extrabold text-white">{label}</span>
        <span className="block text-[11px] text-white/60">{text}</span>
      </span>
      <span
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-[#ff9130]' : 'bg-white/20'}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${on ? 'translate-x-5' : ''}`}
        />
      </span>
    </button>
  );
}

function Controls({ hud, game, touch }: { hud: JetHud; game: JetGame; touch: boolean }) {
  const keys: [string, string][] = touch
    ? [
        ['Left thumb', 'Steer'],
        ['Right buttons', 'Gun, missile, flares, boost, brake'],
      ]
    : [
        ['Mouse, WASD or arrows', 'Steer'],
        ['Space or left click', 'Gun'],
        ['F or right click', 'Missile'],
        ['R', 'Flares'],
        ['Shift', 'Boost'],
        ['X', 'Brake'],
        ['L', 'Autopilot when landing'],
        ['Esc', 'Pause'],
      ];
  return (
    <div className="flex w-full flex-col gap-2">
      <Toggle
        label="Automatic gun"
        text="Fires by itself when an enemy is in the sights"
        on={hud.save.autoGun}
        onChange={(on) => game.setAutoGun(on)}
      />
      <Toggle
        label="Pilot steering"
        text="Pull back to climb, like in a real jet"
        on={hud.save.invert}
        onChange={(on) => game.setInvert(on)}
      />
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-1 pt-1 text-left text-xs">
        {keys.map(([k, what]) => (
          <div key={k} className="contents">
            <dt className="font-bold text-white/55">{k}</dt>
            <dd className="text-white/85">{what}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// ── Hangar ───────────────────────────────────────────────────────────────────

function ModePicker({ hud, game }: { hud: JetHud; game: JetGame }) {
  const picked = modeDef(hud.save.mode);
  return (
    <div data-testid="jet-modes">
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Mode">
        {MODES.map((m) => {
          const on = m.id === hud.save.mode;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => game.setMode(m.id)}
              aria-pressed={on}
              aria-label={`${m.label} mode, credits ×${m.credits}`}
              className="flex flex-col items-center rounded-xl border-2 px-1 py-1.5 transition-colors"
              style={{
                borderColor: on ? m.color : 'transparent',
                background: on ? `${m.color}22` : 'rgba(255,255,255,0.06)',
              }}
            >
              <span className="flex items-center gap-1 text-xs font-extrabold text-white">
                <span style={{ color: m.color }} className="contents">
                  <Ico icon={MODE_ICONS[m.id]} className="hidden h-3.5 w-3.5 min-[360px]:block" />
                </span>
                {m.label}
              </span>
              <span className="flex items-center gap-0.5 text-[10px] font-bold text-[#ffd84d]">
                <CoinIcon className="h-2.5 w-2.5" />×{m.credits}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-left text-[11px] text-white/60">{picked.blurb}</p>
    </div>
  );
}

function Missions({ hud, game }: { hud: JetHud; game: JetGame }) {
  const { unlocked, stars } = hud.save;
  const last = Math.max(CAMPAIGN_LENGTH, unlocked);
  const list = Array.from({ length: last }, (_, i) => i + 1).filter(
    (n) => n <= CAMPAIGN_LENGTH || n > last - 20,
  );
  const picked = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Only the list itself scrolls: the Start button above it has to stay in sight.
    const at = picked.current;
    const list = at?.closest('[role="tabpanel"]');
    if (at && list)
      list.scrollTop += at.getBoundingClientRect().top - list.getBoundingClientRect().top - 60;
  }, []);
  return (
    <div className="grid gap-1.5">
      {list.map((n) => {
        const m = mission(n);
        const open = n <= unlocked;
        const on = n === hud.mission.n;
        return (
          <button
            key={n}
            ref={on ? picked : null}
            type="button"
            disabled={!open}
            onClick={() => game.pick(n)}
            aria-pressed={on}
            aria-label={`Mission ${n}: ${m.name}${open ? '' : ', locked'}`}
            className={`rounded-2xl border-2 p-2 text-left transition-colors enabled:hover:bg-white/10 ${on ? 'border-[#ff9130] bg-[#ff9130]/12' : 'border-transparent bg-white/5'} disabled:opacity-45`}
          >
            <span className="flex items-center gap-2">
              <span
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl text-sm font-extrabold ${on ? 'bg-[#ff9130] text-[#2a0d00]' : 'bg-white/10 text-white'}`}
              >
                {open ? n : <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1 truncate font-brand font-extrabold text-white">
                {m.name}
              </span>
              <Ico icon={SKY_ICONS[m.sky]} className="h-3.5 w-3.5 text-white/45" />
              {open ? <Stars n={stars[n] ?? 0} /> : null}
            </span>
            {on ? (
              <span className="mt-1.5 block text-[12px] leading-snug text-white/70">{m.brief}</span>
            ) : null}
          </button>
        );
      })}
      <p className="px-2 pt-1 text-center text-[11px] text-white/50">
        After mission {CAMPAIGN_LENGTH} the patrols never end.
      </p>
    </div>
  );
}

function Shop({ hud, game, tab }: { hud: JetHud; game: JetGame; tab: Tab }) {
  const { save } = hud;
  if (tab === 'missions') return <Missions hud={hud} game={game} />;

  if (tab === 'jets')
    return (
      <div className="grid gap-2">
        {JETS.map((j) => {
          const owned = save.jets.includes(j.id);
          const on = save.jet === j.id;
          const afford = save.credits >= j.cost;
          const lo = loadout(j.id, save.missile, 1, save.upgrades);
          return (
            <button
              key={j.id}
              type="button"
              disabled={!owned && !afford}
              onClick={() => game.buyJet(j.id)}
              aria-label={owned ? `Fly the ${j.name}` : `Buy the ${j.name}`}
              aria-pressed={on}
              className={`rounded-2xl border-2 p-2.5 text-left transition-colors enabled:hover:bg-white/10 disabled:opacity-60 ${on ? 'border-[#ff9130] bg-[#ff9130]/12' : 'border-transparent bg-white/5'}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-brand font-extrabold text-white">{j.name}</span>
                {on ? (
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#ffb057]">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" /> Flying
                  </span>
                ) : owned ? (
                  <span className="text-xs font-extrabold text-white">Select</span>
                ) : (
                  <Price cost={j.cost} afford={afford} />
                )}
              </span>
              <span className="mb-1.5 block text-[11px] text-white/60">{j.blurb}</span>
              <Stat label="Speed" value={lo.boost} max={210} text={`${kmh(lo.boost)} km/h`} />
              <Stat
                label="Turning"
                value={lo.turn}
                max={2}
                text={`${Math.round(lo.turn * 57)}°/s`}
              />
              <Stat label="Armour" value={lo.maxHp} max={420} text={String(Math.round(lo.maxHp))} />
            </button>
          );
        })}
      </div>
    );

  if (tab === 'missiles')
    return (
      <div className="grid gap-2">
        {MISSILES.map((w) => {
          const level = save.missiles[w.id];
          const on = save.missile === w.id;
          const cost = level ? missileUpgradeCost(w.id, level) : w.cost;
          const afford = save.credits >= cost;
          return (
            <div
              key={w.id}
              className={`flex items-center gap-3 rounded-2xl border-2 p-2.5 text-left ${on ? 'border-[#ff9130] bg-[#ff9130]/12' : 'border-transparent bg-white/5'}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-brand font-extrabold text-white">
                  {w.name}{' '}
                  {level ? <span className="text-xs text-white/60">Lv {level}</span> : null}
                </span>
                <span className="block text-[11px] text-white/60">{w.blurb}</span>
                <span className="mt-0.5 block text-[11px] font-bold text-white/80">
                  {Math.round(missileDamage(w.id, level ?? 1))} damage
                  {w.salvo > 1 ? ` × ${w.salvo}` : ''} · {w.capacity} on board
                </span>
              </span>
              <span className="flex flex-col items-stretch gap-1.5">
                {level ? (
                  <button
                    type="button"
                    onClick={() => game.buyMissile(w.id)}
                    disabled={on}
                    className="rounded-lg bg-white/15 px-2.5 py-1.5 text-[11px] font-extrabold text-white disabled:bg-transparent disabled:text-[#ffb057]"
                  >
                    {on ? 'Loaded' : 'Load'}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => (level ? game.upgradeMissile(w.id) : game.buyMissile(w.id))}
                  disabled={!afford}
                  aria-label={`${level ? 'Upgrade' : 'Buy'} ${w.name}`}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#ffd84d]/15 px-2.5 py-1.5 disabled:opacity-50"
                >
                  {level ? (
                    <ChevronsUp className="h-3.5 w-3.5 text-[#ffd84d]" aria-hidden="true" />
                  ) : null}
                  <Price cost={cost} afford={afford} />
                </button>
              </span>
            </div>
          );
        })}
      </div>
    );

  if (tab === 'upgrades')
    return (
      <div className="grid grid-cols-2 gap-2">
        {UPGRADES.map((u) => {
          const level = save.upgrades[u.id];
          const cost = upgradeCost(u.id, level);
          const afford = save.credits >= cost;
          return (
            <button
              key={u.id}
              type="button"
              disabled={!afford}
              onClick={() => game.buyUpgrade(u.id)}
              aria-label={`Upgrade ${u.name}`}
              className="flex flex-col items-start gap-0.5 rounded-2xl bg-white/5 p-2.5 text-left transition-colors enabled:hover:bg-white/10 disabled:opacity-60"
            >
              <span className="flex w-full items-center justify-between gap-1 text-sm font-bold text-white">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Ico icon={UPGRADE_ICONS[u.id]} className="h-4 w-4 text-[#ffb057]" />
                  <span className="truncate">{u.name}</span>
                </span>
                <span className="text-[10px] whitespace-nowrap text-white/60">Lv {level}</span>
              </span>
              <span className="flex-1 text-[11px] leading-tight text-white/60">{u.text}</span>
              <Price cost={cost} afford={afford} />
            </button>
          );
        })}
      </div>
    );

  return (
    <div className="grid grid-cols-2 gap-2">
      {PAINTS.map((p) => {
        const owned = save.paints.includes(p.id);
        const on = save.paint === p.id;
        const afford = save.credits >= p.cost;
        return (
          <button
            key={p.id}
            type="button"
            // Everyone may look at a paint; it only stays on once it is paid for.
            onClick={() => (owned || afford ? game.buyPaint(p.id) : game.preview(save.jet, p.id))}
            aria-label={owned ? `Paint the jet ${p.name}` : `Buy ${p.name} paint`}
            aria-pressed={on}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') game.preview(save.jet, p.id);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') game.preview(save.jet, save.paint);
            }}
            className={`rounded-2xl border-2 p-2 text-left transition-colors hover:bg-white/10 ${on ? 'border-[#ff9130] bg-[#ff9130]/12' : 'border-transparent bg-white/5'}`}
          >
            <span
              className="mb-1.5 block h-9 rounded-xl"
              style={{
                background: `linear-gradient(105deg, ${p.hull} 0 48%, ${p.shade} 48% 80%, ${p.trim} 80%)`,
              }}
            />
            <span className="flex items-center justify-between gap-1">
              <span className="truncate text-sm font-extrabold text-white">{p.name}</span>
              {on ? (
                <Check className="h-4 w-4 text-[#ffb057]" aria-hidden="true" />
              ) : owned ? (
                <span className="text-xs font-extrabold text-white/80">Use</span>
              ) : (
                <Price cost={p.cost} afford={afford} />
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Hangar({ hud, game, touch }: { hud: JetHud; game: JetGame; touch: boolean }) {
  const goTo = useApp((s) => s.goTo);
  const [tab, setTab] = useState<Tab>('missions');
  const [settings, setSettings] = useState(false);
  const { save, mission: m } = hud;
  const jet = jetDef(save.jet);
  const flown = Object.values(save.stars).reduce((a, b) => a + b, 0);

  return (
    <>
      <div className="safe-area pointer-events-none absolute inset-x-0 top-0 z-10">
        <div className="flex items-center gap-2 p-2 sm:p-3">
          <button
            type="button"
            onClick={() => goTo('menu')}
            aria-label="Back to games"
            className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full bg-black/50 text-white backdrop-blur"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <GameLogo id="jet-ace" className="h-9 w-9 drop-shadow-lg" />
          <h1 className="jet-title font-brand text-2xl font-black tracking-tight sm:text-3xl">
            Jet Ace
          </h1>
          <div className="ml-auto flex items-center gap-2">
            <div
              className="flex items-center gap-1 rounded-full bg-black/50 px-3 py-1.5 text-sm font-extrabold text-white tabular-nums backdrop-blur"
              data-testid="jet-bank"
            >
              <CoinIcon />
              {fmt(save.credits)}
            </div>
            <button
              type="button"
              onClick={() => setSettings(true)}
              aria-label="Controls and settings"
              className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full bg-black/50 text-white backdrop-blur"
            >
              <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div className="jet-panel" data-testid="jet-hangar">
        <div className="flex flex-col gap-2 border-b border-white/10 p-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Previous mission"
              disabled={m.n <= 1}
              onClick={() => game.pick(m.n - 1)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-white disabled:opacity-30"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1 text-center leading-tight" data-testid="jet-mission">
              <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-white/60">
                Mission {m.n}
                <Stars n={save.stars[m.n] ?? 0} className="h-3 w-3" />
              </div>
              <div className="truncate font-brand text-lg font-extrabold text-white">{m.name}</div>
            </div>
            <button
              type="button"
              aria-label="Next mission"
              disabled={m.n >= save.unlocked}
              onClick={() => game.pick(m.n + 1)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-white disabled:opacity-30"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <ModePicker hud={hud} game={game} />
          <Button
            onClick={() => game.start()}
            label={`Start mission ${m.n}`}
            autoFocus={!touch}
            testId="jet-launch"
          >
            <PlaneTakeoff className="h-5 w-5" aria-hidden="true" />
            Start mission
          </Button>
        </div>

        <div className="flex gap-1 p-2" role="tablist" aria-label="Hangar">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                game.preview(save.jet, save.paint);
              }}
              data-testid={`jet-tab-${t.id}`}
              className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-extrabold ${tab === t.id ? 'bg-[#ff9130] text-[#2a0d00]' : 'bg-white/8 text-white/80'}`}
            >
              <Ico icon={t.icon} />
              {t.label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" role="tabpanel">
          <Shop hud={hud} game={game} tab={tab} />
          <p className="mt-3 text-center text-[11px] text-white/50">
            {jet.name} · {missileDef(save.missile).name} · {paintDef(save.paint).name}
            <br />
            {fmt(save.kills)} shot down · {fmt(save.landings)} landings · {flown} stars
          </p>
        </div>
      </div>

      {settings ? (
        <Overlay>
          <h2 className="font-brand text-2xl font-black text-white">Controls</h2>
          <Controls hud={hud} game={game} touch={touch} />
          <Button onClick={() => setSettings(false)} autoFocus={!touch}>
            Done
          </Button>
        </Overlay>
      ) : null}
    </>
  );
}

// ── In the air ───────────────────────────────────────────────────────────────

/** A round button for a thumb. It shows how far it has loaded and how much is left. */
function Pad({
  label,
  icon,
  className,
  onDown,
  onUp,
  count,
  load = 1,
  tone = '#ffffff',
  hot,
  testId,
}: {
  label: string;
  icon: LucideIcon;
  className: string;
  onDown: () => void;
  onUp?: () => void;
  count?: number;
  load?: number;
  tone?: string;
  hot?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-testid={testId}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onDown();
      }}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onLostPointerCapture={onUp}
      onContextMenu={(e) => e.preventDefault()}
      className={`pointer-events-auto absolute grid touch-none place-items-center rounded-full p-[3px] text-white select-none active:scale-95 ${className}`}
      style={{
        background:
          count !== undefined && load < 1
            ? `conic-gradient(${tone} ${load * 360}deg, rgba(255,255,255,0.18) 0deg)`
            : hot
              ? tone
              : 'rgba(255,255,255,0.35)',
      }}
    >
      <span
        className="grid h-full w-full place-items-center rounded-full bg-[#0d121d]/75"
        style={hot ? { background: 'rgba(120,22,14,0.85)' } : undefined}
      >
        <Ico icon={icon} className="h-[42%] w-[42%]" />
      </span>
      {count !== undefined ? (
        <span className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#0d121d] px-1 text-[11px] font-extrabold tabular-nums">
          {count}
        </span>
      ) : null}
    </button>
  );
}

function TouchPads({ hud, game }: { hud: JetHud; game: JetGame }) {
  const hold = (what: Hold) => ({
    onDown: () => game.hold(what, true),
    onUp: () => game.hold(what, false),
  });
  return (
    <div className="jet-pads" data-testid="jet-pads">
      <Pad
        label="Fire the gun"
        icon={Crosshair}
        className="right-0 bottom-0 h-22 w-22"
        {...hold('fire')}
      />
      <Pad
        label="Fire a missile"
        icon={Rocket}
        className="right-[92px] bottom-1 h-16 w-16"
        onDown={() => game.press('missile')}
        count={hud.missiles}
        load={hud.missiles < hud.missileCap ? hud.missileLoad : 1}
        tone="#ff5a48"
        hot={hud.locked && hud.missiles > 0}
        testId="jet-missile"
      />
      <Pad
        label="Drop flares"
        icon={Sparkles}
        className="right-[70px] bottom-[78px] h-14 w-14"
        onDown={() => game.press('flares')}
        count={hud.flares}
        load={hud.flares < hud.flareCap ? hud.flareLoad : 1}
        tone="#ffe14d"
        hot={hud.threat && hud.flares > 0}
        testId="jet-flares"
      />
      <Pad
        label="Boost"
        icon={ChevronsUp}
        className="right-0 bottom-[98px] h-14 w-14"
        {...hold('boost')}
      />
      <Pad
        label="Brake"
        icon={ChevronsDown}
        className="right-0 bottom-[162px] h-12 w-12"
        {...hold('brake')}
      />
    </div>
  );
}

/** What is loaded, for people with a keyboard. */
function Rack({ hud }: { hud: JetHud }) {
  const item = (
    icon: LucideIcon,
    label: string,
    key: string,
    n: number,
    cap: number,
    load: number,
    hot: boolean,
  ) => (
    <div
      className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-white backdrop-blur ${hot ? 'bg-[#a32a1c]/85' : 'bg-black/45'}`}
    >
      <Ico icon={icon} className="h-4 w-4" />
      <span className="text-xs font-extrabold tabular-nums">
        {n}
        <span className="text-white/50">/{cap}</span>
      </span>
      <span className="h-1 w-10 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
        <span
          className="block h-full bg-white/80"
          style={{ width: `${(n < cap ? load : 1) * 100}%` }}
        />
      </span>
      <kbd className="rounded bg-white/15 px-1.5 text-[10px] font-bold">{key}</kbd>
      <span className="sr-only">{label}</span>
    </div>
  );
  return (
    <div className="flex gap-2">
      {item(
        Rocket,
        'Missiles',
        'F',
        hud.missiles,
        hud.missileCap,
        hud.missileLoad,
        hud.locked && hud.missiles > 0,
      )}
      {item(
        Sparkles,
        'Flares',
        'R',
        hud.flares,
        hud.flareCap,
        hud.flareLoad,
        hud.threat && hud.flares > 0,
      )}
    </div>
  );
}

function Flight({ hud, game, touch }: { hud: JetHud; game: JetGame; touch: boolean }) {
  const radar = useCallback((c: HTMLCanvasElement | null) => game.setRadar(c), [game]);
  const deck = hud.state === 'deck';
  const over = hud.state === 'dead' || hud.state === 'lost';
  const hp = Math.max(0, hud.hp / hud.maxHp);
  const text = hud.steps[hud.step] ?? '';

  return (
    <>
      <div
        className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-300"
        style={{
          opacity: hud.hurt && !over ? 1 : 0,
          background: 'radial-gradient(ellipse at center, transparent 55%, rgba(200,30,20,0.42))',
        }}
        aria-hidden="true"
      />
      <div className="safe-area pointer-events-none absolute inset-0 z-10">
        <div className="relative h-full">
          <div className="flex items-start gap-2 p-2 sm:p-3">
            <button
              type="button"
              onClick={() => game.togglePause()}
              aria-label={hud.phase === 'paused' ? 'Resume' : 'Pause'}
              className="pointer-events-auto grid h-10 w-10 shrink-0 place-items-center rounded-full bg-black/50 text-white backdrop-blur"
            >
              <Ico icon={hud.phase === 'paused' ? Play : Pause} className="h-4 w-4 fill-current" />
            </button>
            <div className="mx-auto min-w-0 max-w-sm flex-1">
              {over ? null : (
                <div
                  className="rounded-2xl bg-black/45 px-3 py-1.5 text-center backdrop-blur"
                  data-testid="jet-step"
                >
                  <div className="text-[11px] font-bold text-[#ffb057]">
                    Step {hud.step + 1} of {hud.steps.length}
                  </div>
                  <div className="text-sm leading-tight font-extrabold text-white">
                    {text}
                    {hud.count ? (
                      <span className="ml-1.5 text-[#ffd84d] tabular-nums">
                        {hud.count.done}/{hud.count.of}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex gap-1" aria-hidden="true">
                    {hud.steps.map((_, i) => (
                      <span
                        key={i}
                        className={`h-1 flex-1 rounded-full ${i < hud.step ? 'bg-[#ff9130]' : i === hud.step ? 'bg-white' : 'bg-white/20'}`}
                      />
                    ))}
                  </div>
                </div>
              )}
              {hud.carrier !== null && !over ? (
                <div className="mt-1.5 flex items-center gap-2 rounded-xl bg-black/45 px-3 py-1.5 text-[11px] font-bold text-white">
                  <Anchor className="h-3.5 w-3.5" aria-label="Carrier" />
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
                    <span
                      className="block h-full rounded-full bg-[#7fd4ff]"
                      style={{ width: `${hud.carrier * 100}%` }}
                    />
                  </span>
                  <span className="tabular-nums">{Math.ceil(hud.carrier * 100)}%</span>
                </div>
              ) : null}
            </div>
            <div className="flex w-22 shrink-0 flex-col items-end gap-1.5 sm:w-36">
              <div
                className="flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-sm font-extrabold text-white tabular-nums backdrop-blur"
                data-testid="jet-credits"
              >
                <CoinIcon />
                {fmt(hud.credits)}
              </div>
              <div className="w-full rounded-full bg-black/45 p-[3px]" data-testid="jet-hp">
                <div className="relative h-4 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full transition-[width] duration-200"
                    style={{
                      width: `${hp * 100}%`,
                      background: hp > 0.5 ? '#3fbf7f' : hp > 0.25 ? '#f0a02e' : '#e5432f',
                    }}
                  />
                  <span className="absolute inset-0 flex items-center justify-center gap-1 text-[10px] font-extrabold text-white [text-shadow:0_1px_2px_#000]">
                    <Heart className="h-2.5 w-2.5 fill-current" aria-label="Armour" />
                    {Math.ceil(hud.hp)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {deck ? null : (
            <canvas
              ref={radar}
              className="absolute top-16 left-2 h-20 w-20 sm:left-3 sm:h-28 sm:w-28"
              aria-hidden="true"
            />
          )}

          <div className="absolute inset-x-0 top-[104px] flex flex-col items-center gap-2 px-24 text-center">
            {hud.threat && !over ? (
              <div className="jet-alert flex items-center gap-1.5 rounded-xl bg-[#ffe14d] px-3 py-1 text-sm font-black text-[#2b2200]">
                <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                Missile! Drop flares
              </div>
            ) : null}
            {hud.message && !deck && !over ? (
              <div
                className="rounded-xl bg-black/45 px-3 py-1 text-sm font-bold text-white backdrop-blur"
                role="status"
              >
                {hud.message}
              </div>
            ) : null}
            {over ? (
              <div className="rounded-2xl bg-[#7a160e]/85 px-4 py-2 font-brand text-xl font-black text-white">
                {hud.cause}
              </div>
            ) : null}
          </div>

          {deck ? (
            <div className="jet-briefing">
              <div
                className="pointer-events-auto flex w-full flex-col gap-2.5 rounded-3xl bg-[#121724]/90 p-4 text-left backdrop-blur-md"
                data-testid="jet-briefing"
              >
                <div>
                  <div className="text-[11px] font-bold text-[#ffb057]">
                    Mission {hud.mission.n} · {modeDef(hud.save.mode).label}
                  </div>
                  <div className="font-brand text-xl leading-tight font-extrabold text-white">
                    {hud.mission.name}
                  </div>
                </div>
                <ol className="grid gap-1 text-[13px] text-white/85">
                  {hud.steps.map((s, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <span
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold ${i === 0 ? 'bg-[#ff9130] text-[#2a0d00]' : 'bg-white/12 text-white'}`}
                      >
                        {i + 1}
                      </span>
                      {s}
                    </li>
                  ))}
                </ol>
                <p className="text-xs text-white/60">
                  {touch
                    ? 'Left thumb steers, the buttons on the right fire. Follow the orange marker.'
                    : 'Steer with the mouse or WASD, Space for the gun, F for missiles. Follow the orange marker.'}
                </p>
                <Button
                  onClick={() => game.press('launch')}
                  autoFocus={!touch}
                  testId="jet-takeoff"
                >
                  <PlaneTakeoff className="h-5 w-5" aria-hidden="true" />
                  Take off
                </Button>
              </div>
            </div>
          ) : null}

          {hud.landing ? (
            <div
              className={`absolute flex ${touch ? 'bottom-4 left-3' : 'inset-x-0 bottom-16 justify-center'}`}
            >
              <button
                type="button"
                onClick={() => game.press('autoland')}
                aria-pressed={hud.autoland}
                data-testid="jet-autoland"
                className={`pointer-events-auto inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-extrabold backdrop-blur ${hud.autoland ? 'bg-[#ff9130] text-[#2a0d00]' : 'bg-black/55 text-white'}`}
              >
                <PlaneLanding className="h-4 w-4" aria-hidden="true" />
                {hud.autoland ? 'Autopilot on' : 'Land for me'}
                {touch ? null : (
                  <kbd className="rounded bg-white/20 px-1.5 text-[10px] font-bold">L</kbd>
                )}
              </button>
            </div>
          ) : null}

          {!deck && !over && hud.phase === 'playing' ? (
            touch ? (
              <TouchPads hud={hud} game={game} />
            ) : (
              <div className="absolute inset-x-0 bottom-3 flex justify-center">
                <Rack hud={hud} />
              </div>
            )
          ) : null}
        </div>
      </div>
    </>
  );
}

function Tally({ items }: { items: [label: string, value: string, coin: boolean][] }) {
  return (
    <div className="grid w-full grid-cols-3 gap-2">
      {items.map(([label, value, coin]) => (
        <div key={label} className="rounded-xl bg-white/6 p-2">
          <div className="text-[11px] text-white/60">{label}</div>
          <div className="flex items-center justify-center gap-1 font-brand text-lg font-extrabold text-white">
            {coin ? <CoinIcon /> : null}
            {value}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function JetScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const marksRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<JetGame | null>(null);
  const [hud, setHud] = useState<JetHud | null>(null);
  const [asking, setAsking] = useState(false);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);

  useEffect(() => {
    const canvas = canvasRef.current;
    const marks = marksRef.current;
    if (!canvas || !marks) return;
    const made = new JetGame(canvas, marks, setHud);
    setGame(made);
    return () => {
      made.dispose();
      setGame(null);
    };
  }, []);

  const flying = hud && (hud.phase === 'playing' || hud.phase === 'paused');
  const worth = hud ? hud.credits > 0 || hud.kills > 0 : false;
  const quit = (keep: boolean) => {
    setAsking(false);
    game?.toHangar(keep);
  };

  return (
    <div
      className="relative h-full overflow-hidden bg-[#0d1322] font-brand select-none"
      data-testid="jet-screen"
    >
      <canvas
        ref={canvasRef}
        tabIndex={0}
        className="absolute inset-0 block h-full w-full touch-none outline-none"
        aria-label="Jet Ace. Steer with the mouse, WASD or arrow keys, or your left thumb on touch screens. Space fires the gun, F a missile, R drops flares."
        data-testid="jet-canvas"
      />
      <canvas
        ref={marksRef}
        className="absolute inset-0 block h-full w-full touch-none"
        aria-hidden="true"
        data-testid="jet-marks"
      />

      {hud && game && hud.phase === 'hangar' ? (
        <Hangar hud={hud} game={game} touch={touch} />
      ) : null}
      {hud && game && flying ? <Flight hud={hud} game={game} touch={touch} /> : null}

      {hud && game && hud.phase === 'paused' && !asking ? (
        <Overlay testId="jet-paused">
          <h2 className="font-brand text-3xl font-black text-white">Paused</h2>
          <Controls hud={hud} game={game} touch={touch} />
          <div className="flex flex-wrap justify-center gap-3">
            <Button onClick={() => game.togglePause()} autoFocus={!touch}>
              Resume
            </Button>
            <Button
              onClick={() => (worth ? setAsking(true) : quit(true))}
              tone="plain"
              testId="jet-quit"
            >
              Quit mission
            </Button>
          </div>
        </Overlay>
      ) : null}

      {hud && hud.phase === 'paused' && asking ? (
        <Overlay testId="jet-quit-ask">
          <h2 className="font-brand text-2xl font-black text-white">Save what you earned?</h2>
          <p className="text-sm text-white/75">
            <span className="inline-flex items-center gap-1 align-middle font-extrabold text-[#ffd84d]">
              <CoinIcon />
              {fmt(hud.credits)}
            </span>{' '}
            credits and {hud.kills} shot down. The mission itself starts again next time.
          </p>
          <div className="flex w-full flex-col gap-3">
            <Button onClick={() => quit(true)} autoFocus={!touch} testId="jet-save-quit">
              Save and quit
            </Button>
            <Button onClick={() => quit(false)} tone="plain">
              Quit without saving
            </Button>
            <Button onClick={() => setAsking(false)} tone="plain">
              Keep flying
            </Button>
          </div>
        </Overlay>
      ) : null}

      {hud && game && hud.phase === 'won' ? (
        <Overlay testId="jet-won">
          <div>
            <div className="text-sm font-bold text-[#ffb057]">Mission {hud.mission.n} complete</div>
            <h2 className="jet-title font-brand text-4xl font-black">{hud.mission.name}</h2>
          </div>
          <Stars n={hud.stars} className="h-10 w-10" />
          <p className="text-sm font-bold text-white/80">{GRADES[hud.grade ?? 'safe']}</p>
          <Tally
            items={[
              ['Credits', fmt(hud.earned - hud.bonus), true],
              ['Bonus', fmt(hud.bonus), true],
              ['Shot down', String(hud.kills), false],
            ]}
          />
          {hud.stars < 3 ? (
            <p className="text-xs text-white/60">
              Three stars: keep half your armour and land by hand near the wires.
            </p>
          ) : null}
          <div className="flex flex-wrap justify-center gap-3">
            <Button onClick={() => game.next()} autoFocus={!touch} testId="jet-next">
              Next mission
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </Button>
            <Button onClick={() => game.toHangar()} tone="plain">
              Hangar
            </Button>
          </div>
        </Overlay>
      ) : null}

      {hud && game && hud.phase === 'over' ? (
        <Overlay testId="jet-over">
          <h2 className="font-brand text-3xl font-black text-white">{hud.cause || 'Jet lost'}</h2>
          <p className="text-sm text-white/75">
            You got to step {hud.step + 1} of {hud.steps.length}: {hud.steps[hud.step]}.
          </p>
          <Tally
            items={[
              ['Credits kept', fmt(hud.earned), true],
              ['Shot down', String(hud.kills), false],
              ['In the bank', fmt(hud.save.credits), true],
            ]}
          />
          <div className="flex flex-wrap justify-center gap-3">
            <Button onClick={() => game.start()} autoFocus={!touch} testId="jet-again">
              <Zap className="h-5 w-5" aria-hidden="true" />
              Fly again
            </Button>
            <Button onClick={() => game.toHangar()} tone="plain">
              Hangar
            </Button>
          </div>
          <p className="text-xs text-white/60">Upgrades in the hangar make the next try easier.</p>
        </Overlay>
      ) : null}
    </div>
  );
}
