import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { sendDate, sendPresets, toInputValue } from '../lib/dates';

export default function SchedulePicker({ value, onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const root = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const close = (event) => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !root.current.contains(event.target)) {
        event.stopPropagation();
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', close, true);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close, true);
    };
  }, [isOpen]);

  const choose = (date) => {
    onChange(date);
    setIsOpen(false);
  };

  return (
    <div ref={root} className="sm:relative">
      <button type="button" className="icon-btn" aria-label="Send later" title="Send later" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <Clock className={`h-5 w-5 ${value ? 'text-gold-text' : ''}`} />
      </button>
      {isOpen && (
        <div className="popover inset-x-3 bottom-full mb-1 sm:inset-x-auto sm:left-0 sm:mb-2 sm:w-72" role="group" aria-label="Send later">
          {sendPresets().map(({ label, date }) => (
            <button key={label} type="button" onClick={() => choose(date)} className="flex w-full items-baseline justify-between rounded-lg px-3 py-2.5 text-left text-sm hover:bg-hover">
              <span className="font-medium">{label}</span>
              <span className="text-muted">{sendDate(date)}</span>
            </button>
          ))}
          <label className="mt-1 block border-t border-line px-3 pb-2 pt-3 text-sm">
            <span className="font-medium">Another time</span>
            <input
              type="datetime-local"
              min={toInputValue(new Date())}
              value={value ? toInputValue(value) : ''}
              onChange={(event) => onChange(event.target.value ? new Date(event.target.value) : null)}
              className="mt-1.5 h-10 w-full rounded-lg border border-line bg-surface px-2"
            />
          </label>
        </div>
      )}
    </div>
  );
}
