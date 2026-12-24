import { MessageCircle, SendHorizontal, Users, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MAX_CHAT_LENGTH, type ChatLine, type RoomGame } from '@frontier/shared/rooms';
import { useRoom } from '../../online/roomStore';
import { useFriend } from './Presence';

const QUICK: Record<RoomGame, readonly string[]> = {
  chess: ['Hi!', 'Good move!', 'One moment', 'Good game!'],
  carrom: ['Hi!', 'Nice shot!', 'One moment', 'Good game!'],
  pinball: ['Hi!', 'Great score!', 'So close!', 'Good game!'],
  madness: ['Hi!', 'Nice shot!', 'Oh no!', 'Good game!'],
  'madness-chess': ['Hi!', 'Good move!', 'Traitor!', 'Good game!'],
};
/** How long a new message stays on show when the chat is closed. */
const PEEK_MS = 5000;

/**
 * Chat with the other players: a button that counts unread messages, and the conversation
 * below it. It opens from the top of the screen, clear of a phone's keyboard, and the game
 * carries on behind it.
 */
export function Chat({ game, className }: { game: RoomGame; className: string }) {
  const playing = useRoom((s) => s.phase === 'playing');
  const chat = useRoom((s) => s.chat);
  const sending = useRoom((s) => s.sending);
  const seat = useRoom((s) => s.seat);
  const readUpTo = useRoom((s) => s.readUpTo);
  const { say, readChat } = useRoom.getState();
  const friend = useFriend();
  const players = useRoom((s) => s.players);
  const many = players.length > 2;
  const title = many ? 'Everyone' : friend.name;
  const nameOf = (l: ChatLine) =>
    l.seat === seat ? 'You' : many ? (l.name ?? players[l.seat]?.name ?? 'A friend') : friend.name;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [peeked, setPeeked] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const unread = chat.filter((l) => l.seat !== seat && l.at > readUpTo);
  const newest = unread.at(-1);
  const newestAt = newest?.at ?? 0;

  useEffect(() => {
    if (open && newestAt) readChat();
  }, [open, newestAt, readChat]);
  useEffect(() => {
    if (open || !newestAt) return;
    const t = setTimeout(() => setPeeked(newestAt), PEEK_MS);
    return () => clearTimeout(t);
  }, [open, newestAt]);
  useEffect(() => {
    if (open) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [open, chat, sending]);
  useEffect(() => {
    // On a phone this would bring up the keyboard over the quick replies.
    if (open && matchMedia('(pointer: fine)').matches) input.current?.focus();
  }, [open]);

  if (!playing) return null;
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const bubble = 'max-w-[85%] rounded-2xl px-3 py-1.5 text-sm break-words';
  return (
    <div
      className="pointer-events-auto relative z-30 ml-auto font-brand"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) close();
      }}
    >
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={unread.length ? `Chat, ${unread.length} new` : 'Chat'}
        aria-expanded={open}
        title="Chat"
        className={className}
        data-testid="chat-button"
      >
        <MessageCircle className="h-5 w-5" aria-hidden="true" />
      </button>
      {unread.length && !open ? (
        <span
          className="pointer-events-none absolute top-0.5 right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#ff4d6d] px-1 text-[10px] leading-none font-extrabold text-white"
          aria-hidden="true"
          data-testid="chat-unread"
        >
          {unread.length > 9 ? '9+' : unread.length}
        </span>
      ) : null}

      <div role="status">
        {!open && newest && newest.at > peeked ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="absolute top-full right-0 mt-2 w-max max-w-[min(16rem,70vw)] rounded-2xl rounded-tr-sm border border-white/20 bg-[#1d1535]/95 px-3 py-2 text-left text-sm text-white shadow-xl"
            data-testid="chat-peek"
          >
            <span className="block text-xs font-bold text-[#c4b5fd]">{nameOf(newest)}</span>
            <span className="line-clamp-3 break-words">{newest.text}</span>
          </button>
        ) : null}
      </div>

      {open ? (
        <section
          aria-label={`Chat with ${many ? 'everyone' : friend.name}`}
          className="absolute top-full right-0 mt-2 flex max-h-[min(20rem,calc(100dvh-4.5rem))] w-[min(20rem,calc(100vw-1rem))] flex-col gap-2 rounded-2xl border border-white/20 bg-gradient-to-b from-[#1d1535] to-[#0c0818] p-3 text-left text-white shadow-2xl"
          data-testid="chat-panel"
        >
          <div className="flex items-center gap-2">
            <span className="text-xl leading-none" aria-hidden="true">
              {many ? <Users className="h-5 w-5" /> : friend.avatar}
            </span>
            <h2 className="min-w-0 flex-1 truncate text-sm font-extrabold">{title}</h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close chat"
              className="grid h-8 w-8 place-items-center rounded-full bg-white/10 hover:bg-white/20"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div
            ref={list}
            role="log"
            aria-label="Messages"
            tabIndex={0}
            className="flex min-h-12 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain"
            data-testid="chat-lines"
          >
            {chat.length + sending.length === 0 ? (
              <p className="m-auto text-sm text-white/60">
                Say hello to {many ? 'everyone' : friend.name}.
              </p>
            ) : null}
            {chat.map((l) => (
              <p
                key={l.at}
                className={`${bubble} ${l.seat === seat ? 'self-end bg-[#7c3aed]' : 'self-start bg-white/12'}`}
              >
                {many && l.seat !== seat ? (
                  <span className="block text-xs font-bold text-[#c4b5fd]">{nameOf(l)}</span>
                ) : (
                  <span className="sr-only">{nameOf(l)}: </span>
                )}
                {l.text}
              </p>
            ))}
            {sending.map((text, i) => (
              <p key={i} className={`${bubble} self-end bg-[#7c3aed] opacity-55`}>
                <span className="sr-only">Sending: </span>
                {text}
              </p>
            ))}
          </div>
          <div className="flex shrink-0 flex-wrap gap-1.5">
            {QUICK[game].map((text) => (
              <button
                key={text}
                type="button"
                onClick={() => say(text)}
                className="rounded-full border border-[#a78bfa]/50 bg-[#7c3aed]/20 px-2.5 py-1 text-xs font-bold text-white hover:bg-[#7c3aed]/45"
              >
                {text}
              </button>
            ))}
          </div>
          <form
            className="flex shrink-0 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              say(draft);
              setDraft('');
            }}
          >
            <input
              ref={input}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={MAX_CHAT_LENGTH}
              aria-label="Message"
              placeholder="Type a message"
              autoComplete="off"
              enterKeyHint="send"
              className="min-w-0 flex-1 rounded-xl border-2 border-white/15 bg-black/40 px-3 py-1.5 text-base text-white outline-none placeholder:text-white/40 focus:border-[#a78bfa]"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label="Send"
              className="grid w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-b from-[#a78bfa] to-[#7c3aed] text-white disabled:opacity-40"
            >
              <SendHorizontal className="h-5 w-5" aria-hidden="true" />
            </button>
          </form>
        </section>
      ) : null}
    </div>
  );
}
