const ADDRESS = /^[^@\s<>,;"]+@[^@\s<>,;"]+\.[^@\s<>,;".]+$/;

export const isAddress = (text) => ADDRESS.test(text.trim());

/** 'Ana Li <ana@x.com>' -> { name: 'Ana Li', email: 'ana@x.com' } */
export function parsePerson(text = '') {
  const match = text.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);
  if (!match) return { name: '', email: text.trim() };
  return { name: match[1].replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, '$1'), email: match[2].trim() };
}

/** Split a To/Cc header on commas that aren't inside quotes. */
export const parsePeople = (text = '') =>
  (text.match(/(?:"(?:\\.|[^"\\])*"|[^,"])+/g) || [])
    .map(parsePerson)
    .filter((person) => person.email);

export const displayName = ({ name, email }) => name || email || 'Unknown sender';

export const formatPerson = ({ name, email }) =>
  name ? `"${name.replace(/(["\\])/g, '\\$1')}" <${email}>` : email;

export const samePerson = (a, b) => a.email.toLowerCase() === b.email.toLowerCase();

export const withoutDuplicates = (people) =>
  people.filter((person, i) => people.findIndex((other) => samePerson(person, other)) === i);
