import { prefixSubject, quoteForward, quoteReply } from './emailContent';
import { isAddress, parsePeople, parsePerson, samePerson, withoutDuplicates } from './people';

/**
 * The email being written.
 *
 * People are { name, email, relation? }. Someone the assistant couldn't pin down
 * is { label, relation, matches } until the user picks or types an address.
 */
let nextId = 1;

export const emptyDraft = () => ({
  id: nextId++,
  to: [],
  cc: [],
  bcc: [],
  subject: '',
  body: '',
  quoted: '',
  files: [],
  replyTo: null, // The message being answered
  sendAt: null,
  heard: '', // The last instruction, shown so mishearings are easy to spot
  previous: null, // Subject and body before the assistant's last change
});

export const isUnresolved = (person) => !person.email;

/** Has the user put anything in this that would be a loss? */
export const hasContent = (draft) =>
  Boolean(draft && (draft.body.trim() || draft.files.length || (!draft.replyTo && (draft.subject || draft.to.length))));

export function replyDraft(message, myEmail, toAll = false) {
  const me = { email: myEmail };
  const sender = parsePerson(message.replyTo || message.from);
  const wroteIt = samePerson(parsePerson(message.from), me);
  const to = wroteIt ? parsePeople(message.to) : [sender];
  const others = withoutDuplicates([...parsePeople(message.to), ...parsePeople(message.cc)]).filter(
    (person) => isAddress(person.email) && !samePerson(person, me) && !to.some((p) => samePerson(p, person))
  );
  return {
    ...emptyDraft(),
    to,
    cc: toAll ? others : [],
    subject: prefixSubject('Re', message.subject),
    quoted: quoteReply(message),
    replyTo: message,
  };
}

/** Would "reply all" reach anyone "reply" doesn't? */
export const hasOtherRecipients = (message, myEmail) =>
  replyDraft(message, myEmail, true).cc.length > 0;

export const forwardDraft = (message) => ({
  ...emptyDraft(),
  subject: prefixSubject('Fwd', message.subject),
  quoted: quoteForward(message),
});

const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

/**
 * Is this person already in the list? Models often repeat existing recipients, and
 * "Priya" must not reopen the question of which Priya once it has been answered.
 */
const isListed = (list, { label, matches }) =>
  list.some((person) => {
    if (person.email && matches.some((match) => samePerson(match, person))) return true;
    const known = words(`${person.name || ''} ${person.email || person.label} ${person.relation || ''}`);
    return words(label).length > 0 && words(label).every((word) => known.includes(word));
  });

/** Merge what the assistant returned into the draft. */
export function applyAssistant(draft, result, heard) {
  const next = { ...draft, heard, previous: { subject: draft.subject, body: draft.body } };
  next.body = result.body;
  // A reply keeps its subject: changing it would break the thread.
  if (!draft.replyTo && result.subject) next.subject = result.subject;

  ['to', 'cc', 'bcc'].forEach((field) => {
    next[field] = result.people[field].reduce((list, person) => {
      if (isListed(list, person)) return list;
      const { relation, matches } = person;
      return [...list, matches.length === 1 ? { ...matches[0], relation } : person];
    }, draft[field]);
  });
  return next;
}

// --- Surviving a refresh, or being signed out mid-sentence ---
// Kept per tab and per account. Attached files can't be stored.

const storageKey = (email) => `echo-mail:draft:${email}`;

export function saveDraft(email, draft) {
  try {
    if (hasContent(draft)) sessionStorage.setItem(storageKey(email), JSON.stringify({ ...draft, files: [] }));
    else sessionStorage.removeItem(storageKey(email));
  } catch {
    // Storage is full or blocked; the draft is still open in the page.
  }
}

export function loadDraft(email) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(email)));
    return saved && { ...saved, id: nextId++, sendAt: saved.sendAt && new Date(saved.sendAt) };
  } catch {
    return null;
  }
}
