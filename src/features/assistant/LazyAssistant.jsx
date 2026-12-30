import React, { useEffect, useRef, useState } from 'react';
import SakugaButton from '../../app/components/SakugaButton';
import SakugaInput from '../../app/components/SakugaInput';
import { loadSakuga } from '../../app/components/sakugaLoader';
import { askAssistant, askForComment } from './assistantClient';
import { onReelEvent } from '../extras/reelsBus';
import { useMovable } from '../../app/hooks/useMovable';

const GREETING = 'oh you want something... ask if you must, but i make no promises.';

const buttonBase =
  'rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-medium text-ink transition-colors hover:border-border-strong hover:bg-surface-subtle active:bg-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50';

const MAX_MESSAGES = 60;
const PEEK_MS = 8000; // how long the pop-up next to the launcher stays

export default function LazyAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [peek, setPeek] = useState(null);
  const [peekSide, setPeekSide] = useState('left'); // which side of the launcher the pop-up sits on
  const move = useMovable('unproductive_pos_assistant');
  const launcherRef = useRef(null);
  const launcherBoxRef = useRef(null);
  const inputRef = useRef(null);
  const logRef = useRef(null);
  const abortRef = useRef(null);

  // Latest values for the reel listener, which is set up once.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const openRef = useRef(open);
  openRef.current = open;
  const idCounter = useRef(0);
  const newId = () => {
    idCounter.current += 1;
    return idCounter.current;
  };
  const peekTimer = useRef(0);
  const reel = useRef({ active: false, since: 0, gap: 1, generating: false, abort: null, failures: 0 });

  useEffect(() => {
    loadSakuga('button', 'input');
  }, []);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      setPeek(null);
    }
  }, [open]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, busy, error]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      reel.current.abort?.abort();
      clearTimeout(peekTimer.current);
    },
    [],
  );

  useEffect(() => {
    async function commentOn(current) {
      const state = reel.current;
      state.generating = true;
      const controller = new AbortController();
      state.abort = controller;
      try {
        const recent = messagesRef.current.filter((m) => m.auto).map((m) => m.content);
        const text = await askForComment(current, recent, controller.signal);
        if (!state.active || controller.signal.aborted) return;
        setMessages((list) =>
          [...list, { id: newId(), role: 'assistant', content: text, auto: true, reelUser: current.user }].slice(-MAX_MESSAGES),
        );
        state.failures = 0;
        if (!openRef.current) {
          // Beside the launcher, on whichever side has room (it can be dragged anywhere).
          const box = launcherBoxRef.current?.getBoundingClientRect();
          setPeekSide(box && box.left < 300 ? 'right' : 'left');
          setPeek(text);
          clearTimeout(peekTimer.current);
          peekTimer.current = setTimeout(() => setPeek(null), PEEK_MS);
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          state.failures += 1;
          state.gap = 4 + state.failures;
        }
      } finally {
        state.generating = false;
      }
    }

    return onReelEvent(({ type, reel: current }) => {
      const state = reel.current;
      if (type === 'stopped') {
        state.active = false;
        state.since = 0;
        state.gap = 1; // the next time they start scrolling, react to the first reel
        state.abort?.abort();
        return;
      }
      state.active = true;
      if (busyRef.current || state.generating) return;
      state.since += 1;
      if (state.since < state.gap) return;
      state.since = 0;
      state.gap = 2 + Math.floor(Math.random() * 2);
      commentOn(current);
    });
  }, []);

  function close() {
    setOpen(false);
    launcherRef.current?.focus();
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  }

  async function send(event) {
    event?.preventDefault?.();
    const text = draft.trim();
    if (!text || busy) return;

    // Messages are updated by id, so a reel comment that arrives while a reply is being written is kept.
    const userMessage = { id: newId(), role: 'user', content: text };
    const placeholder = { id: newId(), role: 'assistant', content: '' };
    const history = [...messagesRef.current, userMessage];
    setMessages((list) => [...list, userMessage, placeholder]);
    setDraft('');
    setError(null);
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const final = await askAssistant(history, controller.signal);
      setMessages((list) => list.map((m) => (m.id === placeholder.id ? { ...m, content: final } : m)));
    } catch (err) {
      if (err.name === 'AbortError') return;
      setMessages((list) => list.filter((m) => m.id !== userMessage.id && m.id !== placeholder.id));
      setError(err.message);
      setDraft(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={move.ref}
      className="fixed bottom-6 right-24 z-40 flex flex-col items-end gap-3 sm:bottom-8 sm:right-28"
      onKeyDown={onKeyDown}
    >
      {open && (
        <section
          role="dialog"
          aria-label="Assistant"
          // Shifted left so it does not sit under the Doomscroll video player, which opens just to its right.
          className="flex h-[min(30rem,calc(100vh-8rem))] w-[min(23rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-lg sm:mr-36"
        >
          <header
            data-drag-handle=""
            title="Drag to move. Double-click to put it back."
            className="flex cursor-grab touch-none items-center justify-between gap-2 border-b border-border bg-surface-subtle px-4 py-3 active:cursor-grabbing"
          >
            <h2 className="font-display text-lg font-bold leading-tight text-ink">Assistant</h2>
            <button type="button" className={buttonBase} onClick={close}>
              Close
            </button>
          </header>

          <div
            ref={logRef}
            role="log"
            aria-live="polite"
            aria-label="Conversation"
            className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 text-sm"
          >
            <p className="max-w-[85%] self-start rounded-lg bg-surface-subtle px-3 py-2 text-ink">
              {GREETING}
            </p>
            {messages.map((m) =>
              m.role === 'user' ? (
                <p
                  key={m.id}
                  className="max-w-[85%] self-end whitespace-pre-wrap rounded-lg bg-accent-soft px-3 py-2 text-ink"
                >
                  {m.content}
                </p>
              ) : (
                <p
                  key={m.id}
                  className="max-w-[85%] self-start whitespace-pre-wrap rounded-lg bg-surface-subtle px-3 py-2 text-ink"
                >
                  {m.auto && (
                    <span className="mb-0.5 block text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                      watching reels{m.reelUser ? ` · @${m.reelUser}` : ''}
                    </span>
                  )}
                  {m.content || (busy ? 'uhh... wait lemmme think...' : '')}
                </p>
              ),
            )}
            {error && (
              <p
                role="alert"
                className="rounded-lg border border-border-strong bg-surface px-3 py-2 text-ink"
              >
                {error}
              </p>
            )}
          </div>

          {/* Sakuga controls live in shadow roots, so Enter and the button call send() directly. */}
          <div className="flex items-center gap-3 border-t border-border px-4 py-3">
            <div className="min-w-0 flex-1">
              <SakugaInput
                id="assistant-input"
                ref={inputRef}
                label="Ask the assistant"
                value={draft}
                onInput={setDraft}
                onEnter={send}
                placeholder="Ask something"
              />
            </div>
            <SakugaButton variant="secondary" onClick={send} disabled={busy || !draft.trim()}>
              {busy ? 'Waiting' : 'Send'}
            </SakugaButton>
          </div>
        </section>
      )}

      <div ref={launcherBoxRef} data-drag-handle="interactive" className="relative">
        {/* A reel comment, shown to the left of the launcher while the chat is closed */}
        {!open && peek && (
          <div role="status" aria-live="polite" className={`absolute top-1/2 w-64 -translate-y-1/2 ${peekSide === 'left' ? 'right-full mr-3' : 'left-full ml-3'}`}>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="w-full cursor-pointer rounded-2xl rounded-br-sm border border-border-strong bg-surface px-3 py-2 text-left text-sm text-ink shadow-lg transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {peek}
            </button>
          </div>
        )}
        <SakugaButton ref={launcherRef} expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide assistant' : 'Need help?'}
        </SakugaButton>
      </div>
    </div>
  );
}
