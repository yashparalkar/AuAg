import { Clock, Inbox, LogOut, OctagonAlert, PenLine, Send } from 'lucide-react';
import { toHash } from '../hooks/useRoute';
import Mark from './Mark';

const FOLDERS = [
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'sent', label: 'Sent', icon: Send },
  { id: 'scheduled', label: 'Scheduled', icon: Clock },
  { id: 'spam', label: 'Spam', icon: OctagonAlert },
];

export const folderLabel = (id) => FOLDERS.find((folder) => folder.id === id).label;

export default function Sidebar({ user, route, draft, isOpen, onClose, onCompose, onSignOut }) {
  return (
    <>
      {isOpen && <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col bg-canvas transition-transform md:visible md:static md:w-52 md:translate-x-0 ${
          isOpen ? 'translate-x-0' : 'invisible -translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center gap-2.5 px-5">
          <Mark />
          <span className="text-[17px] font-bold">Echo Mail</span>
        </div>

        <div className="px-3 pb-3 pt-1">
          <button type="button" onClick={onCompose} title="New message (c)" className="btn-primary w-full">
            <PenLine className="h-4 w-4" /> New message
          </button>
          {draft && (
            <a
              href={toHash({ ...route, composing: true })}
              onClick={onClose}
              className="mt-2 block rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:bg-hover"
            >
              <span className="block text-xs text-muted">Unfinished draft</span>
              <span className="block truncate font-medium">{draft.subject || draft.body.trim() || 'No subject'}</span>
            </a>
          )}
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3" aria-label="Folders">
          {FOLDERS.map(({ id, label, icon: Icon }) => {
            const isCurrent = route.folder === id && !route.search;
            return (
              <a
                key={id}
                href={toHash({ folder: id })}
                onClick={onClose}
                aria-current={isCurrent ? 'page' : undefined}
                className={`flex h-10 items-center gap-3 rounded-lg px-3 text-sm ${
                  isCurrent ? 'bg-surface font-semibold text-text shadow-sm' : 'font-medium text-muted hover:text-text'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" /> {label}
              </a>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 p-3">
          {user.picture ? (
            <img src={user.picture} alt="" referrerPolicy="no-referrer" className="h-8 w-8 rounded-full" />
          ) : (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-silver text-sm font-semibold text-ink">
              {user.name.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1 leading-tight" title={user.email}>
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <button type="button" onClick={onSignOut} aria-label="Sign out" title="Sign out" className="icon-btn -mr-1">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>
    </>
  );
}
