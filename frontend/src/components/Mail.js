import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, RefreshCw, Search, X } from 'lucide-react';
import * as api from '../api';
import { useMailbox } from '../hooks/useMailbox';
import { useMessage } from '../hooks/useMessage';
import { toHash, useRoute } from '../hooks/useRoute';
import { sendDate } from '../lib/dates';
import { applyAssistant, emptyDraft, forwardDraft, hasContent, loadDraft, replyDraft, saveDraft } from '../lib/draft';
import { messageText } from '../lib/emailContent';
import { displayName, formatPerson, parsePerson } from '../lib/people';
import Composer from './Composer';
import EchoBar from './EchoBar';
import MessageList from './MessageList';
import MessageView from './MessageView';
import Sidebar, { folderLabel } from './Sidebar';
import Toast, { useToast } from './Toast';

const ACTIONS = {
  archive: { done: 'Archived', undo: 'unarchive' },
  trash: { done: 'Moved to Trash', undo: 'untrash' },
  not_spam: { done: 'Moved to Inbox', undo: 'spam' },
  unread: { done: 'Marked as unread' },
};

function SearchBox({ value, onSearch, inputRef }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <form
      role="search"
      className="focus-host flex h-10 items-center rounded-lg bg-canvas focus-within:ring-2 focus-within:ring-gold"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(text.trim());
      }}
    >
      <Search className="ml-3 h-4 w-4 shrink-0 text-muted" />
      <input
        ref={inputRef}
        type="text"
        enterKeyHint="search"
        aria-label="Search all mail"
        placeholder="Search all mail"
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm placeholder:text-muted focus:outline-none"
      />
      {text && (
        <button type="button" aria-label="Clear search" className="flex h-10 w-10 items-center justify-center text-muted hover:text-text" onClick={() => { setText(''); onSearch(''); }}>
          <X className="h-4 w-4" />
        </button>
      )}
    </form>
  );
}

function NothingOpen() {
  return (
    <div className="flex h-full flex-col justify-center px-12 pb-10">
      <div className="mx-auto w-full max-w-md">
        <h2 className="text-balance text-2xl font-bold tracking-tight">Open an email, or just start talking.</h2>
        <ul className="mt-5 space-y-2 text-[15px] text-muted">
          <li>“Ask Ana if Thursday still works.”</li>
          <li>“Tell my manager I’m out next week.”</li>
          <li>“Thank Sam for dinner, keep it short.”</li>
        </ul>
        <p className="mt-6 text-sm text-muted">
          Press <kbd className="rounded border border-line px-1.5 py-0.5 font-sans text-text">v</kbd> to speak. You can check everything before it’s sent.
        </p>
      </div>
    </div>
  );
}

export default function Mail({ user, onSignOut }) {
  const [route, navigate] = useRoute();
  const { folder, search, messageId, composing } = route;
  const [toast, showToast, hideToast] = useToast();
  const showError = useCallback((text) => showToast(text, { isError: true }), [showToast]);

  const mailbox = useMailbox(route);
  const { update, remove, forget, refresh } = mailbox;
  const opened = useMessage(messageId, (id) => update(id, { isUnread: false }));

  const [draft, setDraft] = useState(() => loadDraft(user.email));
  const [isWriting, setIsWriting] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const bar = useRef(null);
  const searchInput = useRef(null);

  const list = { folder, search };
  const draftHasContent = hasContent(draft);

  // --- Drafts ---

  const openDraft = useCallback(
    (next) => {
      const replaced = draft;
      setDraft(next);
      setIsMenuOpen(false);
      navigate({ folder, search, composing: true });
      if (hasContent(replaced) && replaced.id !== next.id) {
        showToast('Your other draft was set aside.', { action: { label: 'Go back to it', run: () => setDraft(replaced) } });
      }
    },
    [draft, folder, search, navigate, showToast]
  );

  const compose = useCallback(
    () => openDraft(draft && hasContent(draft) && !composing ? draft : emptyDraft()),
    [openDraft, draft, composing]
  );

  // Arriving at the compose URL directly, or going Back to it after sending.
  useEffect(() => {
    if (composing && !draft) setDraft(emptyDraft());
  }, [composing, draft]);

  const leaveComposer = (from) => navigate({ ...list, messageId: from?.replyTo?.id }, { replace: true });

  const closeComposer = () => {
    if (!draftHasContent) setDraft(null);
    leaveComposer(draft);
  };

  const discardDraft = () => {
    const discarded = draft;
    setDraft(null);
    leaveComposer(discarded);
    if (hasContent(discarded)) {
      showToast('Draft discarded', { action: { label: 'Undo', run: () => { setDraft(discarded); navigate({ ...list, composing: true }); } } });
    }
  };

  useEffect(() => saveDraft(user.email, draft), [user.email, draft]);

  // Text is saved as it's typed, but attachments would be lost.
  const hasFiles = Boolean(draft?.files.length);
  useEffect(() => {
    if (!hasFiles) return undefined;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasFiles]);

  const signOut = () => {
    if (draftHasContent && !window.confirm('Sign out and discard your unfinished draft?')) return;
    saveDraft(user.email, null);
    onSignOut();
  };

  const forward = async () => {
    const { message } = opened;
    const next = forwardDraft(message);
    openDraft(next);
    if (!message.attachments.length) return;
    try {
      const files = await Promise.all(
        message.attachments.map(async (a) => new File([await api.getAttachment(a)], a.filename, { type: a.mimeType }))
      );
      setDraft((current) => (current?.id === next.id ? { ...current, files: [...files, ...current.files] } : current));
    } catch {
      showError("The original attachments couldn't be added. Download them and attach them yourself.");
    }
  };

  /** Act on what was said: revise the open draft, answer the open email, or start a new one. */
  const instruct = async (instruction) => {
    const target = composing && draft ? draft : opened.message ? replyDraft(opened.message, user.email) : emptyDraft();
    if (target !== draft) openDraft(target);
    const names = (people) => people.map((p) => p.name || p.email || p.label);
    setIsWriting(true);
    try {
      const result = await api.writeDraft({
        instruction,
        draft: { to: names(target.to), cc: names(target.cc), bcc: names(target.bcc), subject: target.subject, body: target.body },
        replyTo: target.replyTo && {
          from: target.replyTo.from,
          subject: target.replyTo.subject,
          text: messageText(target.replyTo),
        },
      });
      setDraft((current) => (current?.id === target.id ? applyAssistant(current, result, instruction) : current));
    } finally {
      setIsWriting(false);
    }
  };

  const send = async () => {
    setIsSending(true);
    const people = [...draft.to, ...draft.cc, ...draft.bcc];
    const addresses = (field) => draft[field].map(formatPerson).join(', ');
    try {
      await api.sendEmail(
        {
          to: addresses('to'),
          cc: addresses('cc'),
          bcc: addresses('bcc'),
          subject: draft.subject,
          body: draft.quoted ? `${draft.body}\n\n${draft.quoted}` : draft.body,
          messageId: draft.replyTo?.id,
          scheduledTime: draft.sendAt?.toISOString(),
          relations: JSON.stringify(Object.fromEntries(people.filter((p) => p.relation).map((p) => [p.email, p.relation]))),
        },
        draft.files
      );
      forget(draft.sendAt ? 'scheduled' : 'sent');
      setDraft(null);
      leaveComposer(draft);
      if (draft.sendAt) {
        showToast(`Scheduled for ${sendDate(draft.sendAt)}`, { action: { label: 'View', run: () => navigate({ folder: 'scheduled' }) } });
      } else {
        showToast(`Sent to ${draft.to.map(displayName).join(', ')}`);
      }
    } catch (error) {
      showError(error.message);
    } finally {
      setIsSending(false);
    }
  };

  // --- Actions on received mail ---

  const act = async (action) => {
    const id = messageId;
    const { done, undo } = ACTIONS[action];
    const isUnread = action === 'unread';
    const staysListed = isUnread || (action === 'archive' && search); // Searches cover all mail.
    const restore = isUnread ? () => update(id, { isUnread: false }) : staysListed ? () => {} : remove(id);
    if (isUnread) update(id, { isUnread: true });
    opened.forget(id);
    navigate(list);
    try {
      await api.messageAction(id, action);
      if (!isUnread && (search || folder !== 'inbox')) forget('inbox');
      showToast(done, undo && {
        action: {
          label: 'Undo',
          run: async () => {
            restore();
            try {
              await api.messageAction(id, undo);
              if (action === 'trash' && folder === 'inbox') await api.messageAction(id, 'unarchive');
            } catch (error) {
              remove(id);
              showError(error.message);
            }
          },
        },
      });
    } catch (error) {
      restore();
      showError(error.message);
    }
  };

  const cancelScheduled = async (message) => {
    const restore = remove(message.id);
    try {
      await api.cancelScheduled(message.id);
      showToast(message.status === 'failed' ? 'Dismissed' : "Cancelled. It's still in your Gmail drafts.");
    } catch (error) {
      restore();
      showError(error.message);
      refresh();
    }
  };

  // --- Keyboard ---

  const shortcuts = useRef({});
  shortcuts.current = {
    c: compose,
    v: () => bar.current.toggle(),
    '/': () => searchInput.current.focus(),
    r: () => !composing && opened.message && openDraft(replyDraft(opened.message, user.email)),
    e: () => !composing && opened.message?.labels.includes('INBOX') && act('archive'),
    Escape: () => (isMenuOpen ? setIsMenuOpen(false) : composing ? closeComposer() : navigate(list)),
  };
  useEffect(() => {
    const onKey = (event) => {
      const isTyping = event.target.closest?.('input, textarea, select');
      if (event.metaKey || event.ctrlKey || event.altKey || (isTyping && event.key !== 'Escape')) return;
      const run = shortcuts.current[event.key];
      if (!run) return;
      event.preventDefault();
      run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const isPaneOpen = composing || Boolean(messageId);
  const title = search ? 'Search results' : folderLabel(folder);
  const placeholder = composing && draft?.body
    ? 'Ask for a change, like “shorter”'
    : !composing && opened.message
      ? `Tell Echo how to reply to ${displayName(parsePerson(opened.message.from)).split(' ')[0]}`
      : 'Tell Echo what to write';

  useEffect(() => {
    const unread = folder === 'inbox' && !search ? mailbox.messages.filter((m) => m.isUnread).length : 0;
    document.title = `${unread ? `(${unread}) ` : ''}${title} · Echo Mail`;
  }, [folder, search, title, mailbox.messages]);

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar
        user={user}
        route={route}
        draft={!composing && draftHasContent ? draft : null}
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        onCompose={compose}
        onSignOut={signOut}
      />

      <div className="flex min-w-0 flex-1 flex-col md:py-2 md:pr-2">
        <div className="flex min-h-0 flex-1 overflow-hidden border-line bg-surface md:rounded-xl md:border">
          <section aria-label={title} className={`w-full flex-col border-line lg:flex lg:w-[360px] lg:shrink-0 lg:border-r xl:w-[400px] ${isPaneOpen ? 'hidden' : 'flex'}`}>
            <header className="shrink-0 border-b border-line px-4 pb-3 pt-2">
              <div className="flex h-11 items-center">
                <button type="button" className="icon-btn -ml-2 mr-1 md:hidden" aria-label="Menu" onClick={() => setIsMenuOpen(true)}>
                  <Menu className="h-5 w-5" />
                </button>
                <h1 className="min-w-0 flex-1 truncate text-lg font-bold tracking-tight md:pl-2">{title}</h1>
                <button type="button" className="icon-btn -mr-2" aria-label="Refresh" title="Refresh" disabled={mailbox.status === 'loading'} onClick={refresh}>
                  <RefreshCw className={`h-[18px] w-[18px] ${mailbox.status === 'loading' ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <SearchBox value={search} inputRef={searchInput} onSearch={(query) => navigate(query ? { search: query } : { folder })} />
            </header>
            <div key={search || folder} className="min-h-0 flex-1 overflow-y-auto">
              <MessageList mailbox={mailbox} route={route} onCancelScheduled={cancelScheduled} />
            </div>
          </section>

          <div className={`min-w-0 flex-1 lg:block ${isPaneOpen ? 'block' : 'hidden'}`}>
            {composing ? (
              draft && (
                <Composer
                  key={draft.id}
                  draft={draft}
                  isWriting={isWriting}
                  isSending={isSending}
                  canSchedule={user.canSchedule}
                  onChange={(changes) => setDraft((current) => ({ ...current, ...changes }))}
                  onSend={send}
                  onDiscard={discardDraft}
                  onClose={closeComposer}
                />
              )
            ) : messageId ? (
              <MessageView
                message={opened.message}
                error={opened.error}
                retry={opened.retry}
                folder={folder}
                user={user}
                backHref={toHash(list)}
                onAction={act}
                onReply={(toAll) => openDraft(replyDraft(opened.message, user.email, toAll))}
                onForward={forward}
                onError={showError}
              />
            ) : (
              <NothingOpen />
            )}
          </div>
        </div>

        <div className="shrink-0 border-t border-line bg-surface px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:border-0 md:bg-transparent md:px-0 md:pb-0 md:pt-2">
          <EchoBar ref={bar} placeholder={placeholder} onInstruction={instruct} onError={showError} />
        </div>
      </div>

      <Toast toast={toast} onClose={hideToast} atTop={composing} />
    </div>
  );
}
