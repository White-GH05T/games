import { useEffect } from 'react';
import { useHud, type Notification } from '../../state/hudStore';

const DISMISS_MS = 5000;
/** Threats stay up longer, so there is time to look. */
const DANGER_DISMISS_MS = 12_000;

const toneClass: Record<Notification['tone'], string> = {
  info: 'border-l-ink-faint',
  highlight: 'border-l-ember',
  warning: 'border-l-danger',
  danger: 'border-l-red-500 bg-red-950/80 ring-1 ring-red-500/60',
};

function Toast({
  notification,
  onFocus,
}: {
  notification: Notification;
  onFocus: (x: number, z: number) => void;
}) {
  const dismiss = useHud((s) => s.dismiss);
  useEffect(() => {
    const timer = setTimeout(
      () => dismiss(notification.id),
      notification.tone === 'danger' ? DANGER_DISMISS_MS : DISMISS_MS,
    );
    return () => clearTimeout(timer);
  }, [notification.id, notification.tone, dismiss]);
  const focus = notification.focus;
  return (
    <div
      className={`panel border-l-4 px-4 py-2.5 ${toneClass[notification.tone]}`}
      role="status"
      data-tone={notification.tone}
    >
      <div className="text-sm font-medium">{notification.title}</div>
      {notification.body ? <div className="text-xs text-ink-muted">{notification.body}</div> : null}
      {focus ? (
        <button
          type="button"
          className="pointer-events-auto mt-1.5 rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500"
          onClick={() => {
            onFocus(focus.x, focus.z);
            dismiss(notification.id);
          }}
          data-testid="notification-focus"
        >
          Show me
        </button>
      ) : null}
    </div>
  );
}

export function Notifications({ onFocus }: { onFocus: (x: number, z: number) => void }) {
  const notifications = useHud((s) => s.notifications);
  return (
    <div
      className="pointer-events-none absolute top-20 right-3 flex w-64 flex-col gap-2"
      aria-live="polite"
    >
      {notifications.map((n) => (
        <Toast key={n.id} notification={n} onFocus={onFocus} />
      ))}
    </div>
  );
}
