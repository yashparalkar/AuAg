import { useCallback, useEffect, useRef, useState } from 'react';
import { getMessage } from '../api';

/** One opened email, kept in memory so going back to it is instant. */
export function useMessage(id, onRead) {
  const cache = useRef(new Map());
  const [state, setState] = useState({ id: null });
  const [attempt, setAttempt] = useState(0);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;

  useEffect(() => {
    if (!id) return undefined;
    const cached = cache.current.get(id);
    if (cached) {
      setState({ id, message: cached });
      return undefined;
    }
    const controller = new AbortController();
    getMessage(id, { signal: controller.signal })
      .then((message) => {
        cache.current.set(id, message);
        setState({ id, message });
        onReadRef.current(id);
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ id, error: error.message });
      });
    return () => controller.abort();
  }, [id, attempt]);

  const retry = useCallback(() => {
    setState({ id: null });
    setAttempt((n) => n + 1);
  }, []);
  /** Fetch again next time, which also marks it as read again. */
  const forget = useCallback((messageId) => cache.current.delete(messageId), []);

  const current = state.id === id ? state : {};
  return { message: current.message || null, error: current.error || null, retry, forget };
}
