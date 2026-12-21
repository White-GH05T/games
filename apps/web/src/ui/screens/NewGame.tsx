import {
  DIFFICULTY_IDS,
  gameData,
  WORLD_SIZE_IDS,
  type DifficultyId,
  type WorldSizeId,
} from '@frontier/game-data';
import { MAX_SEED_LENGTH } from '@frontier/simulation';
import { useState, type FormEvent } from 'react';
import { newSaveId } from '../../game/saves';
import { randomSeed } from '../../services/seed';
import { useServiceStatus } from '../../services/health';
import { useApp, type HostKind } from '../../state/appStore';
import { Button } from '../components/Button';
import { MenuShell } from '../components/MenuShell';

const WORLD_SIZE_LABEL: Record<WorldSizeId, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
};

export function NewGame() {
  const { goTo, startGame } = useApp();
  const status = useServiceStatus();
  const [seed, setSeed] = useState(randomSeed);
  const [difficulty, setDifficulty] = useState<DifficultyId>('normal');
  const [worldSize, setWorldSize] = useState<WorldSizeId>('medium');
  const [host, setHost] = useState<HostKind>('local');

  const trimmed = seed.trim();
  const seedError =
    trimmed.length === 0
      ? 'Enter a seed or generate one.'
      : trimmed.length > MAX_SEED_LENGTH
        ? `At most ${MAX_SEED_LENGTH} characters.`
        : null;
  const serverUnavailable = host === 'server' && status.gameServer !== 'online';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (seedError || serverUnavailable) return;
    startGame({ seed: trimmed, difficulty, worldSize, host, saveId: newSaveId() });
  };

  return (
    <MenuShell title="New settlement" subtitle="Every seed generates a different world.">
      <form onSubmit={submit} className="flex flex-col gap-8">
        <section>
          <label htmlFor="seed" className="mb-2 block text-sm font-medium text-ink-muted">
            World seed
          </label>
          <div className="flex gap-2">
            <input
              id="seed"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              maxLength={MAX_SEED_LENGTH + 10}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={seedError !== null}
              aria-describedby="seed-help"
              className="min-w-0 flex-1 rounded-lg border border-edge-strong bg-surface px-3 py-2.5 font-mono text-sm text-ink outline-none focus:border-ember"
            />
            <Button onClick={() => setSeed(randomSeed())}>Randomize</Button>
          </div>
          <p
            id="seed-help"
            className={`mt-2 text-xs ${seedError ? 'text-danger' : 'text-ink-faint'}`}
          >
            {seedError ?? 'Share a seed to let friends play the same map.'}
          </p>
        </section>

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink-muted">Difficulty</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {DIFFICULTY_IDS.map((id) => {
              const def = gameData.difficulties[id];
              const selected = id === difficulty;
              return (
                <label
                  key={id}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                    selected
                      ? 'border-ember bg-ember/10'
                      : 'border-edge bg-surface/60 hover:border-edge-strong'
                  }`}
                >
                  <input
                    type="radio"
                    name="difficulty"
                    value={id}
                    checked={selected}
                    onChange={() => setDifficulty(id)}
                    className="sr-only"
                  />
                  <span className="block font-display text-lg">{def.name}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-ink-muted">
                    {def.description}
                  </span>
                  <span className="mt-3 block text-xs text-ink-faint">
                    {def.startingSurvivors} survivors at start
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink-muted">World size</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {WORLD_SIZE_IDS.map((id) => {
              const tiles = gameData.worldGen.sizes[id];
              const selected = id === worldSize;
              return (
                <label
                  key={id}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                    selected
                      ? 'border-ember bg-ember/10'
                      : 'border-edge bg-surface/60 hover:border-edge-strong'
                  }`}
                >
                  <input
                    type="radio"
                    name="worldSize"
                    value={id}
                    checked={selected}
                    onChange={() => setWorldSize(id)}
                    className="sr-only"
                  />
                  <span className="block text-sm font-medium">{WORLD_SIZE_LABEL[id]}</span>
                  <span className="mt-1 block text-xs text-ink-muted">
                    {tiles} × {tiles} tiles
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink-muted">Simulation</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <HostOption
              value="local"
              current={host}
              onChange={setHost}
              title="This device"
              description="Runs offline in your browser."
            />
            <HostOption
              value="server"
              current={host}
              onChange={setHost}
              title="Game server"
              description={
                status.gameServer === 'online'
                  ? 'Runs on the authoritative server.'
                  : status.gameServer === 'checking'
                    ? 'Checking server…'
                    : 'Server unreachable.'
              }
              disabled={status.gameServer === 'offline'}
            />
          </div>
        </fieldset>

        <div className="flex flex-wrap justify-between gap-3">
          <Button variant="ghost" onClick={() => goTo('frontierMenu')}>
            Back
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={seedError !== null || serverUnavailable}
          >
            Found settlement
          </Button>
        </div>
      </form>
    </MenuShell>
  );
}

function HostOption(props: {
  value: HostKind;
  current: HostKind;
  onChange: (v: HostKind) => void;
  title: string;
  description: string;
  disabled?: boolean;
}) {
  const selected = props.value === props.current;
  return (
    <label
      className={`rounded-xl border p-4 transition-colors ${
        props.disabled
          ? 'cursor-not-allowed border-edge opacity-50'
          : selected
            ? 'cursor-pointer border-ember bg-ember/10'
            : 'cursor-pointer border-edge bg-surface/60 hover:border-edge-strong'
      }`}
    >
      <input
        type="radio"
        name="host"
        value={props.value}
        checked={selected}
        disabled={props.disabled}
        onChange={() => props.onChange(props.value)}
        className="sr-only"
      />
      <span className="block text-sm font-medium">{props.title}</span>
      <span className="mt-1 block text-xs text-ink-muted">{props.description}</span>
    </label>
  );
}
