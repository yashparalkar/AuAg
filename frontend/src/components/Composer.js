import { useLayoutEffect, useRef, useState } from 'react';
import { Paperclip, Send, Trash2, X } from 'lucide-react';
import { sendDate } from '../lib/dates';
import { isUnresolved } from '../lib/draft';
import { fileSize } from '../lib/emailContent';
import { displayName } from '../lib/people';
import RecipientField from './RecipientField';
import SchedulePicker from './SchedulePicker';

const MAX_FILES_BYTES = 25 * 1024 * 1024;

/** What stops this draft being sent, in words, or null. */
export function problemWith(draft) {
  const unclear = [...draft.to, ...draft.cc, ...draft.bcc].find(isUnresolved);
  if (unclear) return `Choose an address for “${unclear.label}” first.`;
  if (!draft.to.length) return 'Add a recipient first.';
  if (!draft.subject.trim()) return 'Add a subject first.';
  if (draft.files.reduce((sum, file) => sum + file.size, 0) > MAX_FILES_BYTES) return 'Attachments are over the 25 MB limit.';
  if (draft.sendAt && draft.sendAt <= new Date()) return 'That send time has passed. Choose a later one.';
  return null;
}

export default function Composer({ draft, isWriting, isSending, canSchedule, onChange, onSend, onDiscard, onClose }) {
  const [showCopies, setShowCopies] = useState(false);
  const [showQuote, setShowQuote] = useState(false);
  const [problem, setProblem] = useState(null);
  const body = useRef(null);
  const filePicker = useRef(null);
  const copiesVisible = showCopies || draft.cc.length > 0 || draft.bcc.length > 0;

  const set = (changes) => {
    setProblem(null);
    onChange(changes);
  };

  // Grow with the text so there is one scrollbar, not two.
  useLayoutEffect(() => {
    body.current.style.height = 'auto';
    body.current.style.height = `${body.current.scrollHeight}px`;
  }, [draft.body]);

  const send = () => {
    const found = problemWith(draft);
    setProblem(found);
    if (!found) onSend();
  };

  const undo = () => set({ ...draft.previous, previous: null, heard: '' });

  return (
    <section
      className="flex h-full flex-col"
      aria-label="Compose"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send();
      }}
    >
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line pl-5 pr-2 lg:pl-8 lg:pr-6">
        <h1 className="min-w-0 flex-1 truncate font-semibold">
          {draft.replyTo ? `Reply to ${draft.to.map((p) => p.email ? displayName(p) : p.label).join(', ') || '…'}` : 'New message'}
        </h1>
        <button type="button" className="icon-btn" aria-label="Discard draft" title="Discard draft" onClick={onDiscard}>
          <Trash2 className="h-5 w-5" />
        </button>
        <button type="button" className="icon-btn" aria-label="Close and keep draft" title="Close and keep draft (Esc)" onClick={onClose}>
          <X className="h-5 w-5" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col px-5 pb-4 lg:px-8">
          <RecipientField label="To" people={draft.to} onChange={(to) => set({ to })} autoFocus={!draft.to.length && !isWriting}>
            {!copiesVisible && (
              <button type="button" className="h-8 shrink-0 rounded-md px-2 text-sm text-muted hover:bg-hover hover:text-text" onClick={() => setShowCopies(true)}>
                Cc, Bcc
              </button>
            )}
          </RecipientField>
          {copiesVisible && (
            <>
              <RecipientField label="Cc" people={draft.cc} onChange={(cc) => set({ cc })} />
              <RecipientField label="Bcc" people={draft.bcc} onChange={(bcc) => set({ bcc })} />
            </>
          )}
          <input
            aria-label="Subject"
            placeholder="Subject"
            value={draft.subject}
            onChange={(event) => set({ subject: event.target.value })}
            className="h-12 w-full border-b border-line bg-transparent text-[17px] font-semibold placeholder:font-normal placeholder:text-muted focus:shadow-[inset_0_-2px_0_rgb(var(--gold))] focus:outline-none"
          />

          {draft.heard && !isWriting && (
            <div className="mt-4 flex animate-rise items-start gap-3 rounded-lg bg-gold-wash px-3 py-2 text-sm">
              <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <span className="text-gold-text">You asked:</span> {draft.heard}
              </p>
              {draft.previous && (
                <button type="button" onClick={undo} className="shrink-0 font-semibold text-gold-text hover:underline">
                  Undo
                </button>
              )}
            </div>
          )}

          <textarea
            ref={body}
            aria-label="Message"
            placeholder="Write here, or tell Echo what to say below."
            value={draft.body}
            readOnly={isWriting}
            autoFocus={draft.to.length > 0 && !isWriting}
            onChange={(event) => set({ body: event.target.value })}
            className={`mt-4 min-h-[10rem] w-full resize-none overflow-hidden bg-transparent text-[15px] leading-relaxed placeholder:text-muted focus:outline-none ${isWriting ? 'animate-pulse text-muted' : ''}`}
          />

          {draft.quoted && (
            <div className="mt-4">
              <button type="button" aria-expanded={showQuote} onClick={() => setShowQuote(!showQuote)} className="rounded-md bg-canvas px-2.5 py-1 text-[13px] font-medium text-muted hover:text-text">
                {showQuote ? 'Hide original email' : 'Show original email'}
              </button>
              {showQuote && (
                <div className="mt-3 whitespace-pre-wrap border-l-2 border-line pl-4 text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{draft.quoted}</div>
              )}
            </div>
          )}

          {draft.files.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Attachments">
              {draft.files.map((file, i) => (
                <li key={`${file.name}-${i}`} className="flex max-w-full items-center gap-2 rounded-lg border border-line py-1 pl-3 pr-1 text-sm">
                  <span className="truncate font-medium">{file.name}</span>
                  <span className="shrink-0 text-muted">{fileSize(file.size)}</span>
                  <button type="button" aria-label={`Remove ${file.name}`} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-text" onClick={() => set({ files: draft.files.filter((_, j) => j !== i) })}>
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <footer className="relative shrink-0 border-t border-line">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-1 gap-y-2 px-5 py-3 lg:px-8">
          <button type="button" onClick={send} disabled={isSending || isWriting} title="Send (⌘ or Ctrl + Enter)" className="btn-primary mr-1">
            <Send className="h-4 w-4" />
            {isSending ? (draft.sendAt ? 'Scheduling…' : 'Sending…') : draft.sendAt ? 'Schedule' : 'Send'}
          </button>
          {canSchedule && <SchedulePicker value={draft.sendAt} onChange={(sendAt) => set({ sendAt })} />}
          <button type="button" className="icon-btn" aria-label="Attach files" title="Attach files" onClick={() => filePicker.current.click()}>
            <Paperclip className="h-5 w-5" />
          </button>
          <input
            ref={filePicker}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              set({ files: [...draft.files, ...event.target.files] });
              event.target.value = ''; // So the same file can be added again after removal.
            }}
          />
          {draft.sendAt && (
            <span className="flex items-center gap-1 text-sm">
              <span className="text-gold-text">{sendDate(draft.sendAt)}</span>
              <button type="button" className="rounded px-1.5 py-1 text-muted hover:text-text hover:underline" onClick={() => set({ sendAt: null })}>
                Send now instead
              </button>
            </span>
          )}
          {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
        </div>
      </footer>
    </section>
  );
}
