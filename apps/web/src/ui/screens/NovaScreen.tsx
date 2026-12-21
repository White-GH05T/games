import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ABILITIES,
  SHIPS,
  UPGRADES,
  WEAPONS,
  sectorFor,
  upgradeCost,
  weaponUpgradeCost,
} from '../../arcade/nova/content';
import { NovaGame, type NovaHud } from '../../arcade/nova/NovaGame';
import { useApp } from '../../state/appStore';

type Tab = 'ships' | 'weapons' | 'upgrades';

const UPGRADE_ICONS: Record<string, string> = {
  damage: '💥',
  firerate: '🔥',
  armor: '🛡️',
  shield: '🔷',
  engine: '🚀',
  magnet: '🧲',
  ability: '✨',
  luck: '🍀',
};

const ABILITY_ICONS: Record<string, string> = {
  overdrive: '⚡',
  phase: '👻',
  bulwark: '🛡️',
  nova: '☀️',
  swarm: '🎯',
};

function fmt(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.floor(n));
}

function Bar({
  value,
  max,
  from,
  to,
  label,
  testId,
  thin,
}: {
  value: number;
  max: number;
  from: string;
  to: string;
  label?: ReactNode;
  testId?: string;
  thin?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1e-6, max)) * 100));
  return (
    <div
      className={`relative overflow-hidden rounded-full border border-white/25 bg-black/50 ${thin ? 'h-1.5' : 'h-4 sm:h-5'}`}
    >
      <div
        className="h-full rounded-full transition-[width] duration-150"
        style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${from}, ${to})` }}
      />
      {label ? (
        <span
          className="absolute inset-0 grid place-items-center text-[10px] leading-none font-extrabold text-white [text-shadow:0_1px_2px_#000] sm:text-xs"
          data-testid={testId}
        >
          {label}
        </span>
      ) : null}
    </div>
  );
}

function Pill({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div
      className="flex items-center gap-1 rounded-full border border-white/20 bg-black/50 px-2.5 py-0.5 text-sm font-extrabold whitespace-nowrap text-white tabular-nums backdrop-blur sm:px-3"
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function Button({
  children,
  onClick,
  tone = 'cyan',
  label,
  autoFocus,
  testId,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: 'cyan' | 'gold' | 'plain';
  label?: string;
  autoFocus?: boolean;
  testId?: string;
  disabled?: boolean;
}) {
  const tones = {
    cyan: 'bg-gradient-to-b from-[#5fe8ff] to-[#1f7ad6] shadow-[0_5px_0_#11427a,0_0_26px_rgba(95,232,255,0.5)]',
    gold: 'bg-gradient-to-b from-[#ffe14d] to-[#ff9a1f] text-[#4a2300] shadow-[0_5px_0_#8a4a00,0_0_26px_rgba(255,190,60,0.5)]',
    plain: 'bg-white/15 shadow-[0_4px_0_rgba(0,0,0,0.35)]',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      autoFocus={autoFocus}
      disabled={disabled}
      data-testid={testId}
      className={`rounded-2xl px-6 py-3 font-display text-lg font-extrabold tracking-wide text-white uppercase transition-transform active:translate-y-1 disabled:opacity-50 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

function Overlay({ children }: { children: ReactNode }) {
  return (
    <div className="safe-area absolute inset-0 z-20 grid place-items-center overflow-y-auto bg-[#050a1f]/60 p-3 backdrop-blur-sm">
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border border-[#5fe8ff]/30 bg-gradient-to-b from-[#16245a]/95 to-[#0a1030]/95 p-6 text-center shadow-[0_0_60px_rgba(95,232,255,0.3)]">
        {children}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  max,
  color,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
}) {
  return (
    <div className="flex items-center gap-2 text-[11px] font-bold text-white/70">
      <span className="w-14 shrink-0 text-left uppercase">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.min(100, (value / max) * 100)}%`, background: color }}
        />
      </div>
      <span className="w-10 text-right text-white tabular-nums">{Math.round(value)}</span>
    </div>
  );
}

function Hangar({ hud, game, touch }: { hud: NovaHud; game: NovaGame; touch: boolean }) {
  const goTo = useApp((s) => s.goTo);
  const [tab, setTab] = useState<Tab>('ships');
  const save = hud.save;
  const ship = SHIPS.find((s) => s.id === save.ship) ?? SHIPS[0]!;
  const sector = sectorFor(hud.level);

  return (
    <>
      <div className="safe-area pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-2 p-2 sm:p-3">
        <button
          type="button"
          onClick={() => goTo('menu')}
          aria-label="Back to games"
          className="pointer-events-auto grid h-9 w-9 place-items-center rounded-full bg-black/50 text-lg text-white backdrop-blur"
        >
          ←
        </button>
        <h1 className="nova-title font-display text-2xl font-black tracking-tight sm:text-3xl">
          Nova Strike
        </h1>
        <div className="ml-auto">
          <Pill testId="nova-bank">🪙 {fmt(save.coins)}</Pill>
        </div>
      </div>

      <div
        className="nova-panel absolute inset-x-0 bottom-0 z-10 flex max-h-[60%] flex-col overflow-hidden rounded-t-3xl border-t border-[#5fe8ff]/30 bg-[#0a1030]/92 backdrop-blur-md sm:inset-x-auto sm:top-14 sm:right-3 sm:bottom-3 sm:max-h-none sm:w-[400px] sm:rounded-3xl sm:border"
        data-testid="nova-hangar"
      >
        <div className="flex flex-col gap-2 border-b border-white/10 p-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 text-left">
              <div
                className="font-display text-xl leading-tight font-extrabold"
                style={{ color: ship.colors.glow }}
              >
                {ship.name}
              </div>
              <div className="text-[11px] text-white/60">
                {ABILITY_ICONS[ship.ability]} {ABILITIES[ship.ability].name} ·{' '}
                {WEAPONS.find((w) => w.id === save.weapon)?.name} Lv{' '}
                {save.weapons[save.weapon] ?? 1}
              </div>
            </div>
            <div className="flex items-center gap-1 rounded-2xl bg-black/40 p-1">
              <button
                type="button"
                aria-label="Previous level"
                disabled={hud.level <= 1}
                onClick={() => game.pickLevel(hud.level - 1)}
                className="grid h-8 w-8 place-items-center rounded-xl bg-white/10 text-white disabled:opacity-30"
              >
                ◀
              </button>
              <div className="w-20 text-center leading-tight" data-testid="nova-level">
                <div className="text-sm font-extrabold text-white">Level {hud.level}</div>
                <div className="truncate text-[9px] text-white/60">{sector.name}</div>
              </div>
              <button
                type="button"
                aria-label="Next level"
                disabled={hud.level >= save.unlocked}
                onClick={() => game.pickLevel(hud.level + 1)}
                className="grid h-8 w-8 place-items-center rounded-xl bg-white/10 text-white disabled:opacity-30"
              >
                ▶
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            <Stat label="Hull" value={hud.maxHp} max={Math.max(300, hud.maxHp)} color="#ff5a7a" />
            <Stat
              label="Shield"
              value={hud.maxShield}
              max={Math.max(150, hud.maxShield)}
              color="#5fe8ff"
            />
          </div>
          <Button
            onClick={() => game.launch()}
            tone="gold"
            label={`Launch level ${hud.level}`}
            autoFocus={!touch}
            testId="nova-launch"
          >
            🚀 Launch
          </Button>
        </div>

        <div className="flex gap-1 p-2" role="tablist">
          {(['ships', 'weapons', 'upgrades'] as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              data-testid={`nova-tab-${t}`}
              className={`flex-1 rounded-xl py-1.5 text-sm font-extrabold capitalize ${tab === t ? 'bg-[#5fe8ff] text-[#06224a]' : 'bg-white/10 text-white/80'}`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-3" role="tabpanel">
          {tab === 'ships' ? (
            <div className="grid gap-2">
              {SHIPS.map((s) => {
                const owned = save.ships.includes(s.id);
                const selected = save.ship === s.id;
                const afford = save.coins >= s.cost;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!owned && !afford}
                    onClick={() => game.buyShip(s.id)}
                    aria-label={owned ? `Fly ${s.name}` : `Buy ${s.name}`}
                    className="flex items-center gap-3 rounded-2xl border-2 bg-white/5 p-2 text-left transition-colors enabled:hover:bg-white/10 disabled:opacity-55"
                    style={{ borderColor: selected ? s.colors.glow : 'rgba(255,255,255,0.1)' }}
                  >
                    <span
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-xl"
                      style={{
                        background: `linear-gradient(135deg, ${s.colors.hull}, ${s.colors.trim})`,
                      }}
                    >
                      {ABILITY_ICONS[s.ability]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-display font-extrabold text-white">{s.name}</span>
                      <span className="block text-[11px] text-white/60">
                        {s.blurb} {ABILITIES[s.ability].name}: {ABILITIES[s.ability].text}
                      </span>
                      <span className="block text-[10px] font-bold text-white/50">
                        ❤ {s.hp} · 🔷 {s.shield} · 🚀 {s.speed}
                      </span>
                    </span>
                    <span
                      className={`text-xs font-extrabold whitespace-nowrap ${selected ? 'text-[#7dffb2]' : owned ? 'text-white' : afford ? 'text-[#ffd84d]' : 'text-white/50'}`}
                    >
                      {selected ? 'Flying' : owned ? 'Select' : `🪙 ${fmt(s.cost)}`}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {tab === 'weapons' ? (
            <div className="grid gap-2">
              {WEAPONS.map((w) => {
                const level = save.weapons[w.id];
                const equipped = save.weapon === w.id;
                const cost = level ? weaponUpgradeCost(w.id, level) : w.cost;
                return (
                  <div
                    key={w.id}
                    className="flex items-center gap-3 rounded-2xl border-2 bg-white/5 p-2 text-left"
                    style={{ borderColor: equipped ? w.color : 'rgba(255,255,255,0.1)' }}
                  >
                    <span
                      className="h-10 w-2 shrink-0 rounded-full"
                      style={{ background: w.color, boxShadow: `0 0 12px ${w.color}` }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-display font-extrabold text-white">
                        {w.name}{' '}
                        {level ? <span className="text-xs text-white/60">Lv {level}</span> : null}
                      </span>
                      <span className="block text-[11px] text-white/60">{w.blurb}</span>
                    </span>
                    <span className="flex flex-col gap-1">
                      {level ? (
                        <>
                          <button
                            type="button"
                            onClick={() => game.buyWeapon(w.id)}
                            disabled={equipped}
                            className="rounded-lg bg-white/15 px-2 py-1 text-[11px] font-extrabold text-white disabled:bg-transparent disabled:text-[#7dffb2]"
                          >
                            {equipped ? 'Equipped' : 'Equip'}
                          </button>
                          <button
                            type="button"
                            onClick={() => game.upgradeWeapon(w.id)}
                            disabled={save.coins < cost}
                            aria-label={`Upgrade ${w.name}`}
                            className="rounded-lg bg-[#ffd84d]/20 px-2 py-1 text-[11px] font-extrabold whitespace-nowrap text-[#ffd84d] disabled:opacity-50"
                          >
                            ⬆ 🪙 {fmt(cost)}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => game.buyWeapon(w.id)}
                          disabled={save.coins < cost}
                          aria-label={`Buy ${w.name}`}
                          className="rounded-lg bg-[#ffd84d]/20 px-2 py-1 text-[11px] font-extrabold whitespace-nowrap text-[#ffd84d] disabled:opacity-50"
                        >
                          🪙 {fmt(cost)}
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : null}

          {tab === 'upgrades' ? (
            <div className="grid grid-cols-2 gap-2">
              {UPGRADES.map((u) => {
                const level = save.upgrades[u.id];
                const cost = upgradeCost(u.id, level);
                const afford = save.coins >= cost;
                return (
                  <button
                    key={u.id}
                    type="button"
                    disabled={!afford}
                    onClick={() => game.buyUpgrade(u.id)}
                    aria-label={`Upgrade ${u.name}`}
                    className="flex flex-col items-start gap-0.5 rounded-2xl border-2 border-white/10 bg-white/5 p-2 text-left transition-colors enabled:hover:bg-white/10 disabled:opacity-60"
                  >
                    <span className="flex w-full items-center justify-between text-sm font-bold text-white">
                      <span>
                        {UPGRADE_ICONS[u.id]} {u.name}
                      </span>
                      <span className="text-[10px] text-white/60">Lv {level}</span>
                    </span>
                    <span className="text-[11px] leading-tight text-white/60">{u.text}</span>
                    <span
                      className={`text-xs font-extrabold ${afford ? 'text-[#ffd84d]' : 'text-white/50'}`}
                    >
                      🪙 {fmt(cost)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
          <p className="mt-3 text-center text-[11px] text-white/50">
            {save.best > 0 ? `Best: level ${save.best} cleared · ` : ''}
            {fmt(save.kills)} enemies destroyed
          </p>
        </div>
      </div>
    </>
  );
}

export default function NovaScreen() {
  const goTo = useApp((s) => s.goTo);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<NovaGame | null>(null);
  const [hud, setHud] = useState<NovaHud | null>(null);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const game = new NovaGame(canvas, setHud);
    gameRef.current = game;
    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  const game = gameRef.current;
  const flying = hud && (hud.phase === 'playing' || hud.phase === 'paused');

  return (
    <div className="relative h-full overflow-hidden bg-[#050a1f]" data-testid="nova-screen">
      <div className="absolute inset-0">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          className="block h-full w-full touch-none outline-none"
          aria-label="Nova Strike. Steer with the mouse, WASD or arrow keys, or drag on touch screens. Guns fire on their own. Space uses your ship's ability."
          data-testid="nova-canvas"
        />
      </div>

      {hud && game && hud.phase === 'hangar' ? (
        <Hangar hud={hud} game={game} touch={touch} />
      ) : null}

      {hud && flying ? (
        <div className="safe-area pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-1.5 p-2 sm:p-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => game?.togglePause()}
              aria-label={hud.phase === 'paused' ? 'Resume' : 'Pause'}
              className="pointer-events-auto grid h-9 w-9 shrink-0 place-items-center rounded-full bg-black/50 text-sm text-white backdrop-blur"
            >
              {hud.phase === 'paused' ? '▶' : '❚❚'}
            </button>
            <Pill testId="nova-flight-level">
              Lv {hud.level}
              <span className="hidden text-white/60 sm:inline">· {hud.sector}</span>
            </Pill>
            <div className="flex-1" />
            <Pill testId="nova-power">⚡ {hud.firepower}</Pill>
            <Pill testId="nova-coins">🪙 {fmt(hud.coins)}</Pill>
          </div>
          <div className="mx-auto grid w-full max-w-xl grid-cols-2 gap-1.5">
            <Bar
              value={hud.hp}
              max={hud.maxHp}
              from="#ff2e63"
              to="#ff8fa8"
              label={`❤ ${Math.ceil(hud.hp)}`}
              testId="nova-hp"
            />
            <Bar
              value={hud.shield}
              max={hud.maxShield}
              from="#1f8fd6"
              to="#7ae8ff"
              label={`🔷 ${Math.ceil(hud.shield)}`}
              testId="nova-shield"
            />
          </div>
          {hud.boss !== null ? (
            <div className="mx-auto w-full max-w-md">
              <Bar
                value={hud.boss}
                max={1}
                from="#ff2e97"
                to="#ffd84d"
                label="☠ MOTHERSHIP"
                testId="nova-boss"
              />
            </div>
          ) : (
            <div className="mx-auto w-full max-w-xs">
              <Bar value={hud.progress} max={1} from="#5fe8ff" to="#b15cff" thin />
              <div className="mt-0.5 text-center text-[10px] font-bold text-white/60">
                Wave {Math.max(1, hud.wave)} / {hud.waves}
              </div>
            </div>
          )}
          {hud.warning ? (
            <div className="nova-warning mx-auto mt-6 rounded-xl border-2 border-[#ff3b3b] bg-[#3a0010]/70 px-4 py-2 font-display text-xl font-black tracking-widest text-[#ff6b6b] uppercase">
              ⚠ Mothership incoming
            </div>
          ) : null}
        </div>
      ) : null}

      {hud?.phase === 'playing' ? (
        <>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              game?.useAbility();
            }}
            aria-label={`Use ${ABILITIES[hud.ability].name}`}
            data-testid="nova-ability"
            className="absolute right-4 z-10 grid h-20 w-20 place-items-center rounded-full border-4 border-white/40 text-white sm:h-[72px] sm:w-[72px]"
            style={{
              bottom: 'calc(env(safe-area-inset-bottom) + 1.5rem)',
              background: `conic-gradient(${hud.abilityActive ? '#ffd84d' : '#5fe8ff'} ${(hud.abilityActive ? 1 : hud.charge) * 360}deg, rgba(0,0,0,0.5) 0deg)`,
              opacity: hud.charge >= 1 || hud.abilityActive ? 1 : 0.7,
            }}
          >
            <span className="grid h-full w-full place-items-center rounded-full bg-[#0a1030]/75 leading-none">
              <span className="text-2xl">{ABILITY_ICONS[hud.ability]}</span>
              <span className="-mt-3 text-[9px] font-extrabold uppercase">
                {ABILITIES[hud.ability].name.split(' ')[0]}
              </span>
            </span>
          </button>
          {!touch ? (
            <p className="pointer-events-none absolute bottom-3 left-3 z-10 text-[11px] text-white/45">
              Mouse or WASD to fly · Space: {ABILITIES[hud.ability].name} · Esc: pause
            </p>
          ) : null}
        </>
      ) : null}

      {hud?.phase === 'paused' ? (
        <Overlay>
          <h2 className="font-display text-4xl font-black text-white">Paused</h2>
          <div className="flex flex-wrap justify-center gap-3">
            <Button onClick={() => game?.togglePause()} autoFocus={!touch}>
              Resume
            </Button>
            <Button onClick={() => game?.toHangar()} tone="plain">
              Hangar
            </Button>
          </div>
          <p className="text-xs text-white/60">Leaving keeps the coins you have picked up.</p>
        </Overlay>
      ) : null}

      {hud?.phase === 'cleared' ? (
        <Overlay>
          <div className="text-5xl">🏆</div>
          <h2 className="nova-title font-display text-4xl font-black">
            Level {hud.level} cleared!
          </h2>
          <div className="grid w-full grid-cols-3 gap-2">
            {[
              ['Coins', `🪙 ${fmt(hud.earned - hud.bonus)}`],
              ['Bonus', `🪙 ${fmt(hud.bonus)}`],
              ['Kills', String(hud.kills)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-black/30 p-2">
                <div className="text-[10px] tracking-wide text-white/60 uppercase">{label}</div>
                <div className="font-display text-lg font-extrabold text-white">{value}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <Button onClick={() => game?.next()} tone="gold" autoFocus={!touch} testId="nova-next">
              Level {hud.level + 1} ▶
            </Button>
            <Button onClick={() => game?.toHangar()} tone="plain">
              Hangar
            </Button>
          </div>
          <p className="text-xs text-white/60">Spend your coins in the hangar to upgrade.</p>
        </Overlay>
      ) : null}

      {hud?.phase === 'over' ? (
        <Overlay>
          <div className="text-5xl">💥</div>
          <h2 className="font-display text-4xl font-black text-white">Ship destroyed</h2>
          <p className="text-sm text-white/75">
            You reached wave {Math.max(1, hud.wave)} of {hud.waves} and kept{' '}
            <span className="font-extrabold text-[#ffd84d]">🪙 {fmt(hud.earned)}</span>.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button onClick={() => game?.toHangar()} tone="gold" autoFocus={!touch}>
              Upgrade
            </Button>
            <Button onClick={() => game?.launch(hud.level)} tone="plain">
              Retry
            </Button>
          </div>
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
