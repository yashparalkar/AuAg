import { useEffect, useState } from 'react';
import { Archive, ArrowLeft, Forward, Inbox, MailOpen, Reply, ReplyAll, Sparkles, Trash2 } from 'lucide-react';
import { summarize } from '../api';
import { fullDate } from '../lib/dates';
import { hasOtherRecipients } from '../lib/draft';
import { messageText } from '../lib/emailContent';
import { displayName, parsePeople, parsePerson } from '../lib/people';
import Attachments from './Attachments';
import EmailBody from './EmailBody';

function Summary({ state }) {
  if (!state) return null;
  if (state.isLoading)
    return <p role="status" className="mb-6 animate-pulse rounded-xl bg-gold-wash p-4 text-sm text-gold-text">Reading this email…</p>;
  return (
    <section aria-label="Summary" className="mb-6 animate-rise rounded-xl bg-gold-wash p-4 text-[15px] leading-relaxed">
      <p>{state.summary}</p>
      {state.actions.length > 0 && (
        <>
          <h2 className="mt-3 text-sm font-semibold text-gold-text">Asked of you</h2>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {state.actions.map((action) => (
              <li key={action}>{action}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export default function MessageView({ message, error, retry, folder, user, backHref, onAction, onReply, onForward, onError }) {
  const [summary, setSummary] = useState(null);
  const id = message?.id;
  useEffect(() => setSummary(null), [id]);

  const back = (
    <a href={backHref} aria-label="Back to list" className="icon-btn lg:hidden">
      <ArrowLeft className="h-5 w-5" />
    </a>
  );

  if (!message) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-14 items-center px-2 lg:hidden">{back}</div>
        {error ? (
          <div role="alert" className="p-8 text-sm">
            <p>{error}</p>
            <button type="button" onClick={retry} className="btn-quiet mt-3 h-9">Try again</button>
          </div>
        ) : (
          <div role="status" aria-label="Loading email" className="animate-pulse space-y-4 p-8">
            <div className="h-6 w-2/3 rounded bg-line" />
            <div className="h-4 w-1/3 rounded bg-line/70" />
            <div className="h-40 rounded bg-line/40" />
          </div>
        )}
      </div>
    );
  }

  const sender = parsePerson(message.from);
  const isMe = (person) => person.email.toLowerCase() === user.email.toLowerCase();
  const audience = [...parsePeople(message.to), ...parsePeople(message.cc)].map((p) => (isMe(p) ? 'me' : displayName(p)));
  const inInbox = message.labels.includes('INBOX');

  const runSummary = async () => {
    setSummary({ id, isLoading: true });
    try {
      const result = await summarize(`Subject: ${message.subject}\nFrom: ${message.from}\n\n${messageText(message)}`);
      setSummary((current) => (current?.id === id ? { id, ...result } : current));
    } catch (problem) {
      setSummary((current) => (current?.id === id ? null : current));
      onError(problem.message);
    }
  };

  return (
    <article className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center gap-0.5 border-b border-line px-2 lg:px-6" role="toolbar" aria-label="Email actions">
        {back}
        {folder === 'spam' ? (
          <button type="button" className="icon-btn" aria-label="Not spam" title="Not spam: move to inbox" onClick={() => onAction('not_spam')}>
            <Inbox className="h-5 w-5" />
          </button>
        ) : (
          inInbox && (
            <button type="button" className="icon-btn lg:-ml-2.5" aria-label="Archive" title="Archive (e)" onClick={() => onAction('archive')}>
              <Archive className="h-5 w-5" />
            </button>
          )
        )}
        <button type="button" className="icon-btn" aria-label="Move to Trash" title="Move to Trash" onClick={() => onAction('trash')}>
          <Trash2 className="h-5 w-5" />
        </button>
        <button type="button" className="icon-btn" aria-label="Mark as unread" title="Mark as unread" onClick={() => onAction('unread')}>
          <MailOpen className="h-5 w-5" />
        </button>
        <span className="flex-1" />
        <button type="button" className="btn text-gold-text hover:bg-gold-wash" onClick={runSummary} disabled={Boolean(summary)}>
          <Sparkles className="h-4 w-4" /> Summarize
        </button>
        <button type="button" className="icon-btn" aria-label="Reply" title="Reply (r)" onClick={() => onReply(false)}>
          <Reply className="h-5 w-5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-5 py-6 lg:px-8">
          <h1 className="text-balance text-[22px] font-bold leading-snug tracking-tight">{message.subject || 'No subject'}</h1>
          <div className="mb-6 mt-4 flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-silver font-semibold text-ink" aria-hidden="true">
              {displayName(sender).charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold">{displayName(sender)}</span>
                {sender.name && <span className="break-all text-muted">{sender.email}</span>}
              </p>
              <p className="mt-0.5 truncate text-muted">
                to {audience.join(', ') || 'undisclosed recipients'}
              </p>
              <p className="mt-0.5 text-muted sm:hidden">{fullDate(message.date)}</p>
            </div>
            <time className="hidden shrink-0 pt-0.5 text-sm text-muted sm:block">{fullDate(message.date)}</time>
          </div>

          <Summary state={summary} />

          {message.html ? (
            <EmailBody key={message.id} html={message.html} />
          ) : (
            <div className="whitespace-pre-wrap text-[15px] leading-relaxed [overflow-wrap:anywhere]">{message.text || 'This email has no text.'}</div>
          )}

          <Attachments message={message} onError={onError} />

          <div className="mt-8 flex flex-wrap gap-2">
            <button type="button" className="btn-quiet" onClick={() => onReply(false)}>
              <Reply className="h-4 w-4" /> Reply
            </button>
            {hasOtherRecipients(message, user.email) && (
              <button type="button" className="btn-quiet" onClick={() => onReply(true)}>
                <ReplyAll className="h-4 w-4" /> Reply all
              </button>
            )}
            <button type="button" className="btn-quiet" onClick={onForward}>
              <Forward className="h-4 w-4" /> Forward
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
