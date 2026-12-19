import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';

/** One message at a time: showToast('Moved to Trash', { action: { label, run } }) */
export function useToast() {
  const [toast, setToast] = useState(null);
  const showToast = useCallback((text, options = {}) => setToast({ text, ...options, id: Date.now() + Math.random() }), []);
  const hideToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(hideToast, toast.action || toast.isError ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [toast, hideToast]);

  return [toast, showToast, hideToast];
}

/** On phones it sits above the assistant bar, or at the top while the Send button is down there. */
export default function Toast({ toast, onClose, atTop }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-3 md:inset-x-auto md:bottom-20 md:left-3 md:top-auto md:px-0 ${
        atTop ? 'top-16' : 'bottom-24'
      }`}
    >
      {toast && (
        <div
          key={toast.id}
          className="pointer-events-auto flex min-h-[44px] max-w-lg animate-rise items-center gap-1 rounded-xl border border-bar-line bg-bar pl-4 pr-1.5 text-sm text-white shadow-xl shadow-black/20"
        >
          {toast.isError && <span className="mr-2 h-2 w-2 shrink-0 rounded-full bg-[#f08a80]" />}
          <span className="py-2.5 pr-2">{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              className="h-8 shrink-0 rounded-md px-2.5 font-semibold text-gold hover:bg-white/10"
              onClick={() => {
                onClose();
                toast.action.run();
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/60 hover:bg-white/10 hover:text-white"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
