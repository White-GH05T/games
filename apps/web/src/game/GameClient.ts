import { gameData, type SeasonDef } from '@frontier/game-data';
import { PROTOCOL_VERSION, type Command, type SimSpeed } from '@frontier/shared';
import {
  calendarAt,
  gameSecondsAt,
  type SimEvent,
  type SimulationHost,
  type Unsubscribe,
} from '@frontier/simulation';
import { config } from '../config';
import { computeDaylight } from '../render/daylight';
import { GameRenderer } from '../render/GameRenderer';
import type { GameLaunchConfig } from '../state/appStore';
import { useHud } from '../state/hudStore';
import { useSettings } from '../state/settingsStore';
import { ClockModel } from './clockModel';
import { LocalWorkerHost } from './hosts/LocalWorkerHost';
import { RemoteHost } from './hosts/RemoteHost';

/** HUD refresh interval. The HUD shows minutes; it never needs per-frame updates. */
const HUD_INTERVAL_MS = 250;
const FPS_INTERVAL_MS = 500;

const seasonName = (id: string): string => gameData.seasons.find((s) => s.id === id)?.name ?? id;

/**
 * Connects a simulation host, the renderer and the HUD. Owns their lifetimes: create with
 * `GameClient.boot`, release with `dispose`.
 */
export class GameClient {
  private clock: ClockModel | null = null;
  private renderer: GameRenderer | null = null;
  private readonly unsubscribers: Unsubscribe[] = [];
  private disposed = false;

  private constructor(private readonly host: SimulationHost) {}

  static async boot(canvas: HTMLCanvasElement, launch: GameLaunchConfig): Promise<GameClient> {
    const host =
      launch.host === 'server' ? new RemoteHost(config.gameServerUrl) : new LocalWorkerHost();
    const client = new GameClient(host);
    try {
      await client.init(canvas, launch);
    } catch (error) {
      client.dispose();
      throw error;
    }
    return client;
  }

  private async init(canvas: HTMLCanvasElement, launch: GameLaunchConfig): Promise<void> {
    const hud = useHud.getState();
    const settings = useSettings.getState();

    hud.setLoading('Starting renderer…');
    this.renderer = await GameRenderer.create(canvas, {
      renderer: settings.renderer,
      quality: settings.graphicsQuality,
      cameraSettings: () => useSettings.getState(),
    });
    if (this.disposed) return;

    hud.setLoading(
      launch.host === 'server' ? 'Connecting to the game server…' : 'Starting simulation…',
    );
    const snapshot = await this.host.start({ seed: launch.seed, difficulty: launch.difficulty });
    if (this.disposed) return;
    if (
      snapshot.protocolVersion !== PROTOCOL_VERSION ||
      snapshot.gameDataVersion !== gameData.version
    ) {
      throw new Error(
        `Version mismatch: simulation speaks protocol ${snapshot.protocolVersion} / data ${snapshot.gameDataVersion}, ` +
          `this client expects ${PROTOCOL_VERSION} / ${gameData.version}. Reload the page.`,
      );
    }

    const clock = new ClockModel(snapshot, gameData.timing.ticksPerSecond, performance.now());
    this.clock = clock;
    this.unsubscribers.push(
      this.host.onDelta((delta) => {
        clock.apply(delta, performance.now());
        for (const event of delta.events) this.handleEvent(event);
      }),
      this.host.onError((message) => useHud.getState().setError(message)),
      useSettings.subscribe((next, prev) => {
        if (next.graphicsQuality !== prev.graphicsQuality)
          this.renderer?.setQuality(next.graphicsQuality);
        if (!next.showFps) useHud.getState().setFps(null);
      }),
    );

    let lastHud = -Infinity;
    let lastFps = -Infinity;
    const renderer = this.renderer;
    renderer.start(() => {
      const now = performance.now();
      const tick = clock.estimateTick(now);
      const calendar = calendarAt(Math.floor(tick), gameData);
      const hour = (gameSecondsAt(tick, gameData) % 86_400) / 3600;
      const season = gameData.seasons[calendar.seasonIndex] as SeasonDef;
      renderer.applyDaylight(computeDaylight(hour, season));

      if (now - lastHud >= HUD_INTERVAL_MS) {
        lastHud = now;
        useHud.getState().setTime(clock.current, calendar);
      }
      if (useSettings.getState().showFps && now - lastFps >= FPS_INTERVAL_MS) {
        lastFps = now;
        useHud.getState().setFps(Math.round(renderer.engine.getFps()));
      }
    });
    useHud.getState().setRunning(renderer.backendName);
  }

  send(command: Command): void {
    this.host.send(command);
  }

  get paused(): boolean {
    return this.clock?.current.paused ?? false;
  }

  togglePause(): void {
    this.send({ type: this.paused ? 'resume' : 'pause' });
  }

  setSpeed(speed: SimSpeed): void {
    if (this.clock?.current.speed !== speed) this.send({ type: 'setSpeed', speed });
    if (this.paused) this.send({ type: 'resume' });
  }

  rotateCamera(direction: 1 | -1): void {
    this.renderer?.camera.rotate(direction);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.host.dispose();
    this.renderer?.dispose();
    this.renderer = null;
  }

  private handleEvent(event: SimEvent): void {
    const { notify } = useHud.getState();
    switch (event.type) {
      case 'dayStarted': {
        const calendar = calendarAt(event.tick, gameData);
        notify({
          tone: 'info',
          title: `Day ${event.day}`,
          body: `${seasonName(calendar.season)}, year ${calendar.year}`,
        });
        break;
      }
      case 'seasonStarted':
        notify({
          tone: 'highlight',
          title: `${seasonName(event.season)} has arrived`,
          body: `Year ${event.year}`,
        });
        break;
      case 'commandRejected':
        notify({ tone: 'warning', title: 'Not possible', body: event.reason });
        break;
    }
  }
}
