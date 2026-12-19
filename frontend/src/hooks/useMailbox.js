import { useCallback, useEffect, useRef, useState } from 'react';
import { listMessages } from '../api';

const FRESH_MS = 60000;
const EMPTY = { messages: [], nextPageToken: null, status: 'loading', error: null, loadedAt: 0, pages: 0 };

/**
 * The list for a folder or search. Visited lists are kept, shown immediately on
 * return, and refreshed in the background once they're a minute old.
 */
export function useMailbox({ folder, search }) {
  const key = search ? `search:${search}` : folder;
  const [boxes, setBoxes] = useState({});
  const boxesRef = useRef(boxes);
  boxesRef.current = boxes;
  const latest = useRef({}); // key -> newest request, so slow old responses are ignored

  const patch = useCallback((boxKey, change) => {
    setBoxes((all) => {
      const box = all[boxKey] || EMPTY;
      return { ...all, [boxKey]: { ...box, ...(typeof change === 'function' ? change(box) : change) } };
    });
  }, []);

  const load = useCallback(
    async (mode = 'replace') => {
      const request = (latest.current[key] = (latest.current[key] || 0) + 1);
      const isCurrent = () => latest.current[key] === request;
      const more = mode === 'more';
      if (more) patch(key, { status: 'more', error: null });
      if (mode === 'replace') patch(key, { status: 'loading', error: null });

      try {
        const pageToken = more ? boxesRef.current[key].nextPageToken : null;
        const page = await listMessages({ folder, search, pageToken });
        if (!isCurrent()) return;
        patch(key, (box) => {
          if (more) {
            return {
              messages: [...box.messages, ...page.messages.filter((m) => !box.messages.some((b) => b.id === m.id))],
              nextPageToken: page.nextPageToken,
              status: 'ready',
              pages: box.pages + 1,
            };
          }
          if (mode === 'quiet' && box.pages > 1) {
            // Update the top without throwing away pages the user has scrolled through.
            const oldest = page.messages[page.messages.length - 1]?.date || 0;
            const older = box.messages.filter((m) => m.date < oldest);
            return { messages: [...page.messages, ...older], status: 'ready', error: null, loadedAt: Date.now() };
          }
          return { ...page, status: 'ready', error: null, loadedAt: Date.now(), pages: 1 };
        });
      } catch (error) {
        // A failed background refresh isn't worth interrupting anyone for.
        if (isCurrent() && mode !== 'quiet') patch(key, { status: 'error', error: error.message });
      }
    },
    [key, folder, search, patch]
  );

  useEffect(() => {
    const refreshIfStale = () => {
      const box = boxesRef.current[key];
      if (!box?.loadedAt) return;
      const idle = box.status === 'ready';
      if (idle && document.visibilityState === 'visible' && Date.now() - box.loadedAt >= FRESH_MS) load('quiet');
    };
    if (boxesRef.current[key]?.loadedAt) refreshIfStale();
    else load();

    const timer = setInterval(refreshIfStale, FRESH_MS / 4);
    document.addEventListener('visibilitychange', refreshIfStale);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfStale);
    };
  }, [key, load]);

  const update = useCallback((id, changes) => {
    setBoxes((all) =>
      Object.fromEntries(
        Object.entries(all).map(([k, box]) => [
          k,
          { ...box, messages: box.messages.map((m) => (m.id === id ? { ...m, ...changes } : m)) },
        ])
      )
    );
  }, []);

  /** Remove a message from this list. Returns a function that puts it back. */
  const remove = useCallback(
    (id) => {
      const index = (boxesRef.current[key]?.messages || []).findIndex((m) => m.id === id);
      if (index < 0) return () => {};
      const message = boxesRef.current[key].messages[index];
      patch(key, (box) => ({ messages: box.messages.filter((m) => m.id !== id) }));
      return () =>
        patch(key, ({ messages }) =>
          messages.some((m) => m.id === id)
            ? {}
            : { messages: [...messages.slice(0, index), message, ...messages.slice(index)] }
        );
    },
    [key, patch]
  );

  /** Make a list reload next time it's opened. */
  const forget = useCallback((boxKey) => {
    setBoxes(({ [boxKey]: _, ...rest }) => rest);
  }, []);

  return {
    ...(boxes[key] || EMPTY),
    refresh: useCallback(() => load('replace'), [load]),
    loadMore: useCallback(() => load('more'), [load]),
    update,
    remove,
    forget,
  };
}
