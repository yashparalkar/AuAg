import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { searchContacts } from '../api';
import { isUnresolved } from '../lib/draft';
import { displayName, isAddress, parsePeople, samePerson } from '../lib/people';

/** Who to send to: chips, contact search, and "Which Priya?" when it isn't clear. */
export default function RecipientField({ label, people, onChange, autoFocus, children }) {
  const [text, setText] = useState('');
  const [matches, setMatches] = useState([]);
  const [active, setActive] = useState(0);
  const input = useRef(null);
  const id = useId();

  const term = text.trim();
  useEffect(() => {
    if (term.length < 2) {
      setMatches([]);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchContacts(term, controller.signal)
        .then((found) => {
          setMatches(found.filter((c) => !people.some((p) => p.email && samePerson(p, c))));
          setActive(0);
        })
        .catch(() => {}); // Typing a full address still works.
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // People only changes when something is picked, which also clears the text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  const add = (added) => {
    let next = people;
    added.forEach((person) => {
      if (person.email && next.some((p) => p.email && samePerson(p, person))) return;
      // An address typed after "No contact found for Zed" is Zed's.
      const gap = person.email ? next.findIndex((p) => isUnresolved(p) && !p.matches.length) : -1;
      next = gap < 0 ? [...next, person] : next.map((p, i) => (i === gap ? { ...person, relation: p.relation } : p));
    });
    onChange(next);
    setText('');
    setMatches([]);
  };

  const commit = (value) => {
    const entries = parsePeople(value.replace(/[;\n]/g, ','));
    if (!entries.length) return setText('');
    return add(entries.map((p) => (isAddress(p.email) ? p : { label: p.email, relation: null, matches: [] })));
  };

  const onKeyDown = (event) => {
    if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setActive((i) => (i + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
    } else if (event.key === 'Enter' || (event.key === 'Tab' && term)) {
      if (!term) return;
      event.preventDefault();
      if (matches.length && !isAddress(term)) add([matches[active]]);
      else commit(text);
    } else if (event.key === 'Escape' && matches.length) {
      event.stopPropagation();
      setMatches([]);
    } else if (event.key === 'Backspace' && !text && people.length) {
      onChange(people.slice(0, -1));
    }
  };

  const unclear = people.find(isUnresolved);
  const settle = (choice) => onChange(people.map((p) => (p === unclear ? { ...choice, relation: unclear.relation } : p)));

  return (
    <div className="relative border-b border-line">
      <div className="focus-host flex min-h-[46px] items-center gap-2 focus-within:shadow-[inset_0_-2px_0_rgb(var(--gold))]" onClick={() => input.current.focus()}>
        <label htmlFor={id} className="w-10 shrink-0 text-sm text-muted">{label}</label>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 py-1.5">
          {people.map((person, i) => (
            <span
              key={person.email || person.label}
              title={person.email}
              className={`flex h-8 max-w-full items-center gap-1 rounded-full pl-3 pr-1 text-sm ${
                isUnresolved(person) ? 'bg-danger-wash font-medium text-danger' : 'bg-canvas'
              }`}
            >
              <span className="truncate">{person.email ? displayName(person) : `${person.label}?`}</span>
              {person.relation && person.email && <span className="shrink-0 text-muted">{person.relation}</span>}
              <button
                type="button"
                aria-label={`Remove ${person.email ? displayName(person) : person.label}`}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted hover:bg-line hover:text-text"
                onClick={() => onChange(people.filter((_, j) => j !== i))}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          <input
            id={id}
            ref={input}
            value={text}
            autoFocus={autoFocus}
            autoComplete="off"
            spellCheck={false}
            role="combobox"
            aria-expanded={matches.length > 0}
            aria-controls={`${id}-list`}
            aria-activedescendant={matches.length ? `${id}-${active}` : undefined}
            onChange={(event) => (/[,;\n]/.test(event.target.value) ? commit(event.target.value) : setText(event.target.value))}
            onKeyDown={onKeyDown}
            onBlur={() => term && commit(text)}
            className="h-8 min-w-[3rem] flex-1 bg-transparent text-[15px] focus:outline-none"
          />
        </div>
        {children}
      </div>

      {matches.length > 0 && (
        <ul id={`${id}-list`} role="listbox" className="popover left-10 right-0 top-full mt-1 max-h-72 overflow-y-auto">
          {matches.map((contact, i) => (
            <li
              key={contact.email}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(event) => {
                event.preventDefault(); // Keep focus, so blur doesn't commit the half-typed text.
                add([contact]);
              }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer rounded-lg px-3 py-2 text-sm ${i === active ? 'bg-hover' : ''}`}
            >
              <span className="font-medium">{displayName(contact)}</span>
              {contact.relation && <span className="ml-2 text-gold-text">{contact.relation}</span>}
              {contact.name && <span className="block truncate text-muted">{contact.email}</span>}
            </li>
          ))}
        </ul>
      )}

      {unclear && !matches.length && (
        <div className="pb-3 pl-12 text-sm">
          {unclear.matches.length ? (
            <>
              <p className="font-medium">Which {unclear.label}?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {unclear.matches.map((contact) => (
                  <button key={contact.email} type="button" onClick={() => settle(contact)} className="max-w-full rounded-lg border border-line px-3 py-1.5 text-left hover:border-gold hover:bg-gold-wash">
                    <span className="block truncate font-medium">{displayName(contact)}</span>
                    {contact.name && <span className="block truncate text-[13px] text-muted">{contact.email}</span>}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="text-muted">No contact found for “{unclear.label}”. Type their email address.</p>
          )}
        </div>
      )}
    </div>
  );
}
