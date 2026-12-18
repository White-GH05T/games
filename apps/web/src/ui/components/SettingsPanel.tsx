import type { ReactNode } from 'react';
import {
  useSettings,
  type CameraProjection,
  type GraphicsQuality,
  type RendererPreference,
} from '../../state/settingsStore';
import { Button } from './Button';

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-edge py-4 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="text-sm">{label}</div>
        {hint ? <div className="text-xs text-ink-faint">{hint}</div> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-lg border border-edge-strong p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1.5 text-xs transition-colors ${
            o.value === value
              ? 'bg-ember text-night font-semibold'
              : 'text-ink-muted hover:text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Slider(props: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={0.4}
        max={2.5}
        step={0.1}
        value={props.value}
        aria-label={props.label}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="w-40 accent-ember"
      />
      <span className="w-10 text-right font-mono text-xs text-ink-muted">
        {props.value.toFixed(1)}×
      </span>
    </div>
  );
}

function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      onClick={() => props.onChange(!props.checked)}
      className={`relative h-6 w-11 rounded-full transition-colors ${props.checked ? 'bg-ember' : 'bg-white/15'}`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-ink transition-all ${props.checked ? 'left-5.5' : 'left-0.5'}`}
      />
    </button>
  );
}

const QUALITY_OPTIONS: { value: GraphicsQuality; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];
const RENDERER_OPTIONS: { value: RendererPreference; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'webgpu', label: 'WebGPU' },
  { value: 'webgl', label: 'WebGL' },
];

const PROJECTION_OPTIONS: { value: CameraProjection; label: string }[] = [
  { value: 'orthographic', label: 'Isometric' },
  { value: 'perspective', label: 'Perspective' },
];

export function SettingsPanel({ footer }: { footer?: ReactNode }) {
  const s = useSettings();
  return (
    <div className="panel px-5 py-2">
      <Row label="Graphics quality" hint="Resolution and shadows. Applies immediately.">
        <Segmented
          label="Graphics quality"
          value={s.graphicsQuality}
          options={QUALITY_OPTIONS}
          onChange={(graphicsQuality) => s.update({ graphicsQuality })}
        />
      </Row>
      <Row label="Renderer" hint="Applies the next time a game starts. Auto prefers WebGPU.">
        <Segmented
          label="Renderer"
          value={s.renderer}
          options={RENDERER_OPTIONS}
          onChange={(renderer) => s.update({ renderer })}
        />
      </Row>
      <Row
        label="Camera view"
        hint="Isometric keeps every building the same size; perspective adds depth."
      >
        <Segmented
          label="Camera view"
          value={s.cameraProjection}
          options={PROJECTION_OPTIONS}
          onChange={(cameraProjection) => s.update({ cameraProjection })}
        />
      </Row>
      <Row label="Camera pan speed">
        <Slider
          label="Camera pan speed"
          value={s.panSpeed}
          onChange={(panSpeed) => s.update({ panSpeed })}
        />
      </Row>
      <Row label="Zoom speed">
        <Slider
          label="Zoom speed"
          value={s.zoomSpeed}
          onChange={(zoomSpeed) => s.update({ zoomSpeed })}
        />
      </Row>
      <Row label="Edge scrolling" hint="Pan when the pointer touches the screen edge.">
        <Toggle
          label="Edge scrolling"
          checked={s.edgeScrolling}
          onChange={(edgeScrolling) => s.update({ edgeScrolling })}
        />
      </Row>
      <Row label="Floating icons" hint="Status icons over buildings and survivors.">
        <Toggle
          label="Floating icons"
          checked={s.worldIcons}
          onChange={(worldIcons) => s.update({ worldIcons })}
        />
      </Row>
      <Row label="Pause when menu is open" hint="Single-player only.">
        <Toggle
          label="Pause when menu is open"
          checked={s.pauseOnMenu}
          onChange={(pauseOnMenu) => s.update({ pauseOnMenu })}
        />
      </Row>
      <Row label="Show frame rate">
        <Toggle
          label="Show frame rate"
          checked={s.showFps}
          onChange={(showFps) => s.update({ showFps })}
        />
      </Row>
      <div className="flex flex-wrap justify-between gap-3 py-4">
        <Button variant="ghost" onClick={s.reset}>
          Restore defaults
        </Button>
        {footer}
      </div>
    </div>
  );
}
