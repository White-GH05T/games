import type { ServiceState, ServiceStatus } from '../../services/health';

const dot: Record<ServiceState, string> = {
  checking: 'bg-ink-faint animate-pulse',
  online: 'bg-moss',
  offline: 'bg-danger',
};

function Item({ label, state }: { label: string; state: ServiceState }) {
  return (
    <span
      className="inline-flex items-center gap-2"
      data-testid={`service-${label}`}
      data-state={state}
    >
      <span className={`h-2 w-2 rounded-full ${dot[state]}`} />
      <span>
        {label} <span className="text-ink-faint">{state}</span>
      </span>
    </span>
  );
}

export function ServiceStatusBar({ status }: { status: ServiceStatus }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-muted">
      <Item label="api" state={status.api} />
      <Item label="game-server" state={status.gameServer} />
      <span className="text-ink-faint">Single-player works offline.</span>
    </div>
  );
}
