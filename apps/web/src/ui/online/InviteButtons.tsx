import { Check, Copy, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { inviteLink } from '../../online/roomStore';

/** Copies text, or says so if the browser won't allow it. */
function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      window.prompt('Copy this:', text);
    }
  };
  return { copied, copy };
}

/** Copy the player's code, or send friends a link that joins straight away. */
export function InviteButtons({ code, game }: { code: string; game?: string }) {
  const { copied, copy } = useCopy();
  const link = inviteLink(code);
  const share = async () => {
    if (typeof navigator.share !== 'function') return copy('link', link);
    try {
      await navigator.share({
        title: 'Aruran Games',
        text: `Play ${game ?? 'a game'} with me! My code is ${code}`,
        url: link,
      });
    } catch {
      // They closed the share sheet.
    }
  };
  const style =
    'inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/12 px-3 py-2 text-sm font-bold whitespace-nowrap text-white transition-colors hover:bg-white/20';
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <button type="button" className={style} onClick={() => void copy('code', code)}>
        {copied === 'code' ? (
          <Check className="h-4 w-4 text-[#7dffb2]" aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4" aria-hidden="true" />
        )}
        {copied === 'code' ? 'Copied' : 'Copy code'}
      </button>
      <button type="button" className={style} onClick={() => void share()}>
        {copied === 'link' ? (
          <Check className="h-4 w-4 text-[#7dffb2]" aria-hidden="true" />
        ) : (
          <Share2 className="h-4 w-4" aria-hidden="true" />
        )}
        {copied === 'link' ? 'Link copied' : 'Share link'}
      </button>
    </div>
  );
}
