import { useHud } from '../../state/hudStore';
import { useSettings } from '../../state/settingsStore';

/** Bottom-left: controls reminder, renderer backend and optional FPS. */
export function StatusCorner() {
  const fps = useHud((s) => s.fps);
  const renderer = useHud((s) => s.rendererName);
  const showFps = useSettings((s) => s.showFps);
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 flex flex-col gap-1 text-[11px] text-ink-faint">
      <div className="hidden sm:block">
        Click a tile to inspect · WASD / arrows or right-drag to pan · wheel to zoom · Q / E to
        rotate · Space to pause · 1–3 speed · L ledger
      </div>
      <div>
        {renderer}
        {showFps && fps !== null ? (
          <span className="ml-3 font-mono text-ink-muted">{fps} fps</span>
        ) : null}
      </div>
    </div>
  );
}
