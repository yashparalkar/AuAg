import DOMPurify from 'dompurify';
import { fullDate } from './dates';

/** Readable text from an email's HTML. DOMParser runs no scripts and loads no images. */
export function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('style, script, title').forEach((node) => node.remove());
  doc.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  doc
    .querySelectorAll('p, div, tr, li, h1, h2, h3, h4, blockquote')
    .forEach((node) => node.append('\n'));
  return doc.body.textContent
    .replace(/[\u00a0\u200b-\u200f\u034f\u00ad\ufeff]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const messageText = (message) => message.text.trim() || htmlToText(message.html);

/**
 * A complete document for a sandboxed iframe. Email HTML comes from strangers, so
 * it is cleaned here, and the sandbox and content policy block scripts as well.
 */
export function emailDocument(html) {
  const clean = DOMPurify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select', 'base', 'meta', 'link'],
  });
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  // Anything else is an attachment reference or a relative path: a broken icon at best.
  doc.querySelectorAll('img:not([src^="http" i]):not([src^="data:" i])').forEach((img) => img.remove());

  doc.head.insertAdjacentHTML(
    'afterbegin',
    `<meta charset="utf-8">
     <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; font-src https:">
     <meta name="referrer" content="no-referrer">
     <base target="_blank">
     <style>
       html { color-scheme: light; background: #fff; overflow-y: hidden; }
       body { margin: 0; padding: 1px; font: 15px/1.6 system-ui, sans-serif; color: #16171a; overflow-wrap: anywhere; }
       img { max-width: 100%; height: auto; }
       blockquote { margin: 0 0 0 12px; padding-left: 12px; border-left: 2px solid #d9dddf; }
     </style>`
  );
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

export const quoteReply = (message) =>
  `On ${fullDate(message.date)}, ${message.from} wrote:\n${messageText(message)
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')}`;

export const quoteForward = (message) =>
  [
    '---------- Forwarded message ----------',
    `From: ${message.from}`,
    `Date: ${fullDate(message.date)}`,
    `Subject: ${message.subject}`,
    `To: ${message.to}`,
    '',
    messageText(message),
  ].join('\n');

export const prefixSubject = (prefix, subject) =>
  new RegExp(`^${prefix}:`, 'i').test(subject) ? subject : `${prefix}: ${subject}`;

export function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
