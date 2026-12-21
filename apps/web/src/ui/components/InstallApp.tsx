import { useEffect, useState } from 'react';

/** Chrome's install prompt event (not yet in the DOM typings). */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function installed() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * Offers to install the site as an app. Browsers with an install prompt get a button;
 * iPhone and iPad Safari, which has none, get the Add to Home Screen steps instead.
 */
export function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [done, setDone] = useState(installed);
  const [ios] = useState(
    () =>
      /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent),
  );

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setDone(true);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (done || (!prompt && !ios)) return null;

  return (
    <div
      className="panel flex items-center gap-3 p-3 text-sm text-ink-muted"
      data-testid="install-app"
    >
      <span className="text-2xl" aria-hidden="true">
        📲
      </span>
      {prompt ? (
        <>
          <span className="flex-1">
            Install the games as an app: it opens full screen and works offline.
          </span>
          <button
            type="button"
            onClick={() => {
              void prompt.prompt();
              void prompt.userChoice.then((c) => {
                if (c.outcome === 'accepted') setDone(true);
                setPrompt(null);
              });
            }}
            className="shrink-0 rounded-md bg-ember px-3 py-1.5 text-xs font-semibold text-night"
          >
            Install app
          </button>
        </>
      ) : (
        <span className="flex-1">
          To install as an app, tap <strong className="text-ink">Share</strong> then{' '}
          <strong className="text-ink">Add to Home Screen</strong>.
        </span>
      )}
    </div>
  );
}
