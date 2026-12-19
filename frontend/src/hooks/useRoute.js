import { useCallback, useMemo, useSyncExternalStore } from 'react';

// The URL is the only record of where the user is, so Back, Forward, refresh
// and bookmarks work without extra code.
//   #/inbox   #/sent/m/<id>   #/search/<query>   #/inbox/compose

const FOLDERS = ['inbox', 'sent', 'scheduled', 'spam'];

export function parseHash(hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').map(safeDecode);
  const isSearch = parts[0] === 'search' && parts[1];
  const rest = parts.slice(isSearch ? 2 : 1);
  return {
    folder: FOLDERS.includes(parts[0]) ? parts[0] : 'inbox',
    search: isSearch ? parts[1] : '',
    messageId: rest[0] === 'm' && rest[1] ? rest[1] : null,
    composing: rest[0] === 'compose',
  };
}

export function toHash({ folder = 'inbox', search, messageId, composing }) {
  const list = search ? `search/${encodeURIComponent(search)}` : folder;
  if (composing) return `#/${list}/compose`;
  return messageId ? `#/${list}/m/${encodeURIComponent(messageId)}` : `#/${list}`;
}

function safeDecode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const subscribe = (onChange) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const route = useMemo(() => parseHash(hash), [hash]);
  const navigate = useCallback((to, { replace = false } = {}) => {
    const next = toHash(to);
    if (next === window.location.hash) return;
    if (replace) window.location.replace(next);
    else window.location.hash = next;
  }, []);
  return [route, navigate];
}
