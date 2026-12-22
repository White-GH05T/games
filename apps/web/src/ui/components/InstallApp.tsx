import { Download, Share } from 'lucide-react';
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

  if (prompt) {
    return (
      <button
        type="button"
        onClick={() => {
          void prompt.prompt();
          void prompt.userChoice.then((c) => {
            if (c.outcome === 'accepted') setDone(true);
            setPrompt(null);
          });
        }}
        title="Install the games as an app: it opens full screen and works offline."
        className="glass inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10"
        data-testid="install-app"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        Install app
      </button>
    );
  }

  return (
    <p
      className="glass inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs text-white/70"
      data-testid="install-app"
    >
      <Share className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        To install, tap <strong className="text-white">Share</strong> then{' '}
        <strong className="text-white">Add to Home Screen</strong>
      </span>
    </p>
  );
}
