import { Fragment, useEffect, useRef } from 'react';
import { dateGroup, listDate, sendDate } from '../lib/dates';
import { displayName, parsePeople, parsePerson } from '../lib/people';
import { toHash } from '../hooks/useRoute';

const EMPTY_TEXT = {
  inbox: 'Nothing in your inbox.',
  sent: "You haven't sent anything yet.",
  scheduled: 'Nothing is scheduled. Pick a time when you send an email and it will wait here.',
  spam: 'No spam.',
};

const recipients = (to) => `To ${parsePeople(to).map(displayName).join(', ') || 'no one'}`;

function Row({ message, route }) {
  const isOpen = route.messageId === message.id;
  const { isUnread } = message;
  const who = route.folder === 'sent' && !route.search ? recipients(message.to) : displayName(parsePerson(message.from));
  return (
    <a
      href={toHash({ ...route, composing: false, messageId: message.id })}
      aria-current={isOpen ? 'true' : undefined}
      className={`relative block py-3 pl-6 pr-4 ${isOpen ? 'bg-canvas' : 'hover:bg-hover'}`}
    >
      {isUnread && <span className="absolute left-2 top-[18px] h-2 w-2 rounded-full bg-gold" />}
      <span className="flex items-baseline gap-3">
        <span className={`min-w-0 flex-1 truncate text-sm ${isUnread ? 'font-bold' : 'font-medium'}`}>
          {isUnread && <span className="sr-only">Unread. </span>}
          {who}
        </span>
        <span className={`shrink-0 text-xs tabular-nums ${isUnread ? 'font-semibold text-gold-text' : 'text-muted'}`}>
          {listDate(message.date)}
        </span>
      </span>
      <span className={`mt-0.5 block truncate text-sm ${isUnread ? 'font-semibold' : ''}`}>{message.subject || 'No subject'}</span>
      <span className="mt-0.5 block truncate text-[13px] text-muted">{message.snippet}</span>
    </a>
  );
}

function ScheduledRow({ message, onCancel }) {
  const failed = message.status === 'failed';
  return (
    <div className="flex items-start gap-3 py-3 pl-6 pr-3">
      <div className="min-w-0 flex-1">
        <p className={`text-xs font-semibold ${failed ? 'text-danger' : 'text-gold-text'}`}>
          {failed ? `Not sent. Was due ${sendDate(message.date)}` : message.status === 'sending' ? 'Sending now' : sendDate(message.date)}
        </p>
        <p className="mt-0.5 truncate text-sm font-medium">{message.subject || 'No subject'}</p>
        <p className="mt-0.5 truncate text-[13px] text-muted">{recipients(message.to)}</p>
        {failed && <p className="mt-1 text-[13px]">{message.error}</p>}
      </div>
      {message.status !== 'sending' && (
        <button type="button" onClick={() => onCancel(message)} className="btn-quiet h-8 px-3 text-[13px]">
          {failed ? 'Dismiss' : 'Cancel'}
        </button>
      )}
    </div>
  );
}

function Skeleton() {
  return (
    <div role="status" aria-label="Loading messages">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="animate-pulse space-y-2 py-3.5 pl-6 pr-4">
          <div className="h-3 w-2/5 rounded bg-line" />
          <div className="h-3 w-4/5 rounded bg-line/70" />
          <div className="h-3 w-3/5 rounded bg-line/50" />
        </div>
      ))}
    </div>
  );
}

export default function MessageList({ mailbox, route, onCancelScheduled }) {
  const { messages, status, error, nextPageToken, loadMore, refresh } = mailbox;
  const end = useRef(null);
  const isScheduled = route.folder === 'scheduled' && !route.search;

  useEffect(() => {
    if (!nextPageToken || status !== 'ready' || !end.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && loadMore(), { rootMargin: '400px' });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [nextPageToken, status, loadMore]);

  if (status === 'loading' && !messages.length) return <Skeleton />;

  if (!messages.length && status !== 'error') {
    return (
      <p className="px-6 py-10 text-sm text-muted">
        {route.search ? `No mail matches “${route.search}”.` : EMPTY_TEXT[route.folder]}
      </p>
    );
  }

  return (
    <>
      {messages.map((message, i) => {
        const group = isScheduled ? null : dateGroup(message.date);
        const isFirst = group && (i === 0 || dateGroup(messages[i - 1].date) !== group);
        return (
          <Fragment key={message.id}>
            {isFirst && <h2 className="px-6 pb-1 pt-4 text-xs font-semibold text-muted">{group}</h2>}
            <div className="border-b border-line/60">
              {isScheduled ? (
                <ScheduledRow message={message} onCancel={onCancelScheduled} />
              ) : (
                <Row message={message} route={route} />
              )}
            </div>
          </Fragment>
        );
      })}
      {status === 'error' && (
        <div role="alert" className="px-6 py-6 text-sm">
          <p>{error}</p>
          <button type="button" onClick={messages.length ? loadMore : refresh} className="btn-quiet mt-3 h-9">
            Try again
          </button>
        </div>
      )}
      <div ref={end} className="h-4" />
      {status === 'more' && <p role="status" className="pb-6 text-center text-sm text-muted">Loading more…</p>}
    </>
  );
}
