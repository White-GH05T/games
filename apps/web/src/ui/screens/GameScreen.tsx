import type { SimSpeed } from '@frontier/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameClient } from '../../game/GameClient';
import { useApp } from '../../state/appStore';
import { useHud } from '../../state/hudStore';
import { useSettings } from '../../state/settingsStore';
import { Button } from '../components/Button';
import { useWorld } from '../../state/worldStore';
import { BuildingPanel, type BuildingActions } from '../hud/BuildingPanel';
import { BuildMenu } from '../hud/BuildMenu';
import { InGameMenu } from '../hud/InGameMenu';
import { LedgerPanel } from '../hud/LedgerPanel';
import { ExpeditionsPanel } from '../hud/ExpeditionsPanel';
import { Minimap } from '../hud/Minimap';
import { Notifications } from '../hud/Notifications';
import { PlacementHint } from '../hud/PlacementHint';
import { ScoutHint } from '../hud/ScoutHint';
import { PopulationPanel } from '../hud/PopulationPanel';
import { SurvivorPanel, type SurvivorActions } from '../hud/SurvivorPanel';
import { ResourceBar } from '../hud/ResourceBar';
import { StatusCorner } from '../hud/StatusCorner';
import { TileInspector } from '../hud/TileInspector';
import { TopBar } from '../hud/TopBar';

const SPEED_KEYS: Record<string, SimSpeed> = { Digit1: 1, Digit2: 2, Digit3: 4 };

export default function GameScreen() {
  const launch = useApp((s) => s.launch);
  const exitToMenu = useApp((s) => s.exitToMenu);
  const status = useHud((s) => s.status);
  const loadingStage = useHud((s) => s.loadingStage);
  const error = useHud((s) => s.error);
  const containerRef = useRef<HTMLDivElement>(null);
  const clientRef = useRef<GameClient | null>(null);
  const pausedByMenu = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Boot the game. Each boot gets its own canvas so an aborted boot (e.g. React StrictMode's
  // double effect in development) can never share a rendering context with the live one.
  useEffect(() => {
    const container = containerRef.current;
    if (!launch || !container) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'block h-full w-full outline-none';
    canvas.setAttribute('aria-label', 'Game world');
    canvas.dataset.testid = 'game-canvas';
    canvas.tabIndex = 0;
    container.appendChild(canvas);

    let cancelled = false;
    useHud.getState().reset();
    useHud.getState().setLoading('Preparing…');
    GameClient.boot(canvas, launch).then(
      (client) => {
        if (cancelled) client.dispose();
        else clientRef.current = client;
      },
      (err: unknown) => {
        if (!cancelled)
          useHud.getState().setError(err instanceof Error ? err.message : String(err));
      },
    );
    return () => {
      cancelled = true;
      clientRef.current?.dispose();
      clientRef.current = null;
      canvas.remove();
      useHud.getState().reset();
    };
  }, [launch]);

  const buildingActions = useMemo<BuildingActions>(
    () => ({
      close: () => clientRef.current?.selectBuilding(null),
      upgrade: (id) => clientRef.current?.upgradeBuilding(id),
      demolish: (id) => clientRef.current?.demolishBuilding(id),
      setWorkers: (id, workers) => clientRef.current?.setWorkers(id, workers),
      setCrop: (id, crop) => clientRef.current?.setCrop(id, crop),
      setAutoRelocate: (id, enabled) => clientRef.current?.setAutoRelocate(id, enabled),
      relocate: (id) => clientRef.current?.relocateBuilding(id),
      selectSurvivor: (id) => clientRef.current?.focusSurvivor(id),
    }),
    [],
  );

  const survivorActions = useMemo<SurvivorActions>(
    () => ({
      close: () => clientRef.current?.selectSurvivor(null),
      showBuilding: (id) => {
        const client = clientRef.current;
        const building = useWorld.getState().buildings.find((b) => b.id === id);
        if (!client || !building) return;
        client.focusCamera(building.x + 1, building.z + 1);
        client.selectBuilding(id);
      },
      scout: (id) => clientRef.current?.startScouting(id),
      recall: (id) => clientRef.current?.recallScout(id),
    }),
    [],
  );

  const openMenu = useCallback(() => {
    const client = clientRef.current;
    if (
      client &&
      launch?.host === 'local' &&
      useSettings.getState().pauseOnMenu &&
      !client.paused
    ) {
      client.send({ type: 'pause' });
      pausedByMenu.current = true;
    }
    setMenuOpen(true);
  }, [launch]);

  const closeMenu = useCallback(() => {
    if (pausedByMenu.current) clientRef.current?.send({ type: 'resume' });
    pausedByMenu.current = false;
    setMenuOpen(false);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        const world = useWorld.getState();
        if (menuOpen) closeMenu();
        else if (world.placement) clientRef.current?.cancelPlacement();
        else if (world.scouting !== null) clientRef.current?.cancelScouting();
        else if (world.buildMenuOpen) world.toggleBuildMenu(false);
        else if (useHud.getState().ledgerOpen) useHud.getState().toggleLedger(false);
        else if (world.expeditionsOpen) world.toggleExpeditions(false);
        else if (world.populationOpen) world.togglePopulation(false);
        else if (
          world.selected !== null ||
          world.selectedBuilding !== null ||
          world.selectedSurvivor !== null
        )
          clientRef.current?.selectTile(null);
        else openMenu();
        return;
      }
      const client = clientRef.current;
      if (!client || menuOpen) return;
      if (e.code === 'Space') {
        e.preventDefault();
        client.togglePause();
      } else if (e.code === 'KeyL') {
        useHud.getState().toggleLedger();
      } else if (e.code === 'KeyX') {
        useWorld.getState().toggleExpeditions();
      } else if (e.code === 'KeyP') {
        useWorld.getState().togglePopulation();
      } else if (e.code === 'KeyB') {
        useWorld.getState().toggleBuildMenu();
      } else if (e.code === 'KeyN') {
        client.skipNight();
      } else if (e.code === 'KeyR' && useWorld.getState().placement) {
        client.rotatePlacement();
      } else if (e.code in SPEED_KEYS) {
        client.setSpeed(SPEED_KEYS[e.code] as SimSpeed);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen, openMenu, closeMenu]);

  return (
    <div className="relative h-full w-full bg-night">
      <div ref={containerRef} className="absolute inset-0" />

      {status === 'running' ? (
        <>
          <TopBar
            onTogglePause={() => clientRef.current?.togglePause()}
            onSetSpeed={(speed) => clientRef.current?.setSpeed(speed)}
            onOpenMenu={openMenu}
            onSkipNight={() => clientRef.current?.skipNight()}
            onSetAutoSkip={(enabled) => clientRef.current?.setAutoSkipNight(enabled)}
          />
          <ResourceBar />
          <Notifications />
          <Minimap onNavigate={(x, z) => clientRef.current?.focusCamera(x, z)} />
          <LedgerPanel />
          <ExpeditionsPanel send={(command) => clientRef.current?.send(command)} />
          <PopulationPanel onSelect={(id) => clientRef.current?.focusSurvivor(id)} />
          <TileInspector
            onClose={() => clientRef.current?.selectTile(null)}
            onClearThreat={(poi, fighters) =>
              clientRef.current?.send({ type: 'clearThreat', poi, fighters })
            }
            onRecallAssault={(assault) =>
              clientRef.current?.send({ type: 'recallAssault', assault })
            }
            onBuildNear={(type) => clientRef.current?.startPlacement(type)}
          />
          <BuildingPanel actions={buildingActions} />
          <SurvivorPanel actions={survivorActions} />
          <PlacementHint onCancel={() => clientRef.current?.cancelPlacement()} />
          <ScoutHint onCancel={() => clientRef.current?.cancelScouting()} />
          <BuildMenu
            onChoose={(type) => {
              useWorld.getState().toggleBuildMenu(false);
              clientRef.current?.startPlacement(type);
            }}
          />
          <StatusCorner />
        </>
      ) : null}

      {status === 'loading' || status === 'idle' ? (
        <div className="menu-backdrop absolute inset-0 grid place-items-center" role="status">
          <div className="text-center">
            <div className="font-display text-3xl">Founding your settlement</div>
            <div className="mt-3 text-sm text-ink-muted" data-testid="loading-stage">
              {loadingStage}
            </div>
            <div className="mx-auto mt-6 h-1 w-48 overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-1/3 animate-pulse rounded-full bg-ember" />
            </div>
          </div>
        </div>
      ) : null}

      {status === 'error' ? (
        <div className="absolute inset-0 grid place-items-center bg-night/80 p-4">
          <div className="panel max-w-md p-6" role="alert">
            <h2 className="font-display text-2xl">Something went wrong</h2>
            <p className="mt-3 text-sm text-ink-muted">{error}</p>
            <div className="mt-6">
              <Button variant="primary" onClick={exitToMenu}>
                Back to main menu
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {menuOpen && status === 'running' ? (
        <InGameMenu
          onResume={closeMenu}
          onSave={() => void clientRef.current?.saveGame()}
          onExit={() => {
            // Single-player games are saved on the way out; stay if that fails.
            const client = clientRef.current;
            if (!client || !useHud.getState().canSave) exitToMenu();
            else void client.saveGame(true).then((saved) => saved && exitToMenu());
          }}
        />
      ) : null}
    </div>
  );
}
