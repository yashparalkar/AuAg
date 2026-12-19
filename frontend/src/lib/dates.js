const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Whole calendar days from `now` to `date`: 0 today, -1 yesterday, 1 tomorrow. */
export const dayOffset = (date, now = new Date()) =>
  Math.round((startOfDay(date) - startOfDay(now)) / 86400000);

const time = (date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Short date for a list row. */
export function listDate(ms, now = new Date()) {
  if (!ms) return '';
  const date = new Date(ms);
  const days = dayOffset(date, now);
  if (days === 0) return time(date);
  if (days === -1) return 'Yesterday';
  if (days < 0 && days > -7) return date.toLocaleDateString([], { weekday: 'short' });
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
  });
}

/** When a scheduled email goes out: "Today, 6:00 PM". */
export function sendDate(ms, now = new Date()) {
  const date = new Date(ms);
  const days = dayOffset(date, now);
  const day =
    { 0: 'Today', 1: 'Tomorrow', '-1': 'Yesterday' }[days] ||
    date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day}, ${time(date)}`;
}

export const fullDate = (ms) =>
  ms ? new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';

/** Heading a message is filed under in the list. */
export function dateGroup(ms, now = new Date()) {
  const days = dayOffset(new Date(ms), now);
  if (days >= 0) return 'Today';
  if (days === -1) return 'Yesterday';
  if (days > -7) return 'Last 7 days';
  return 'Earlier';
}

/** Suggested send times, skipping any that have passed. */
export function sendPresets(now = new Date()) {
  const at = (days, hour) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour);
  const toMonday = (8 - now.getDay()) % 7 || 7;
  return [
    { label: 'This evening', date: at(0, 18) },
    { label: 'Tomorrow morning', date: at(1, 9) },
    ...(toMonday > 1 ? [{ label: 'Monday morning', date: at(toMonday, 9) }] : []),
  ].filter(({ date }) => date - now > 5 * 60000);
}

/** Value for <input type="datetime-local">, in local time. */
export const toInputValue = (date) =>
  new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
