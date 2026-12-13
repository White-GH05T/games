import { useEffect } from 'react';
import { useHud, type Notification } from '../../state/hudStore';

const DISMISS_MS = 5000;

const toneClass: Record<Notification['tone'], string> = {
  info: 'border-l-ink-faint',
  highlight: 'border-l-ember',
  warning: 'border-l-danger',
};

function Toast({ notification }: { notification: Notification }) {
  const dismiss = useHud((s) => s.dismiss);
  useEffect(() => {
    const timer = setTimeout(() => dismiss(notification.id), DISMISS_MS);
    return () => clearTimeout(timer);
  }, [notification.id, dismiss]);
  return (
    <div className={`panel border-l-4 px-4 py-2.5 ${toneClass[notification.tone]}`} role="status">
      <div className="text-sm font-medium">{notification.title}</div>
      {notification.body ? <div className="text-xs text-ink-muted">{notification.body}</div> : null}
    </div>
  );
}

export function Notifications() {
  const notifications = useHud((s) => s.notifications);
  return (
    <div
      className="pointer-events-none absolute top-20 right-3 flex w-64 flex-col gap-2"
      aria-live="polite"
    >
      {notifications.map((n) => (
        <Toast key={n.id} notification={n} />
      ))}
    </div>
  );
}
