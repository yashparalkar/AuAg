import { dateGroup, listDate, sendDate, sendPresets } from './dates';
import { applyAssistant, emptyDraft, hasContent, loadDraft, replyDraft, saveDraft } from './draft';
import { emailDocument, htmlToText, prefixSubject } from './emailContent';
import { formatPerson, isAddress, parsePeople } from './people';
import { parseHash, toHash } from '../hooks/useRoute';

const at = (...args) => new Date(...args).getTime();
const now = new Date(2026, 4, 13, 9, 30); // Wednesday

describe('dates', () => {
  test('a message from earlier today shows its time, not "Yesterday"', () => {
    expect(listDate(at(2026, 4, 13, 8, 5), now)).toMatch(/8:05/);
    expect(listDate(at(2026, 4, 13, 0, 1), now)).toMatch(/12:01|0?0:01/);
    expect(listDate(at(2026, 4, 12, 23, 59), now)).toBe('Yesterday');
    expect(listDate(at(2026, 4, 9, 12), now)).toBe('Sat');
    expect(listDate(at(2025, 4, 9, 12), now)).toMatch(/2025/);
  });

  test('scheduled mail reads as the future', () => {
    expect(sendDate(at(2026, 4, 13, 18), now)).toMatch(/^Today, /);
    expect(sendDate(at(2026, 4, 14, 9), now)).toMatch(/^Tomorrow, /);
  });

  test('groups and presets', () => {
    expect(dateGroup(at(2026, 4, 7, 1), now)).toBe('Last 7 days');
    expect(dateGroup(at(2026, 4, 6, 1), now)).toBe('Earlier');
    expect(sendPresets(now).map((p) => p.date.getTime())).toEqual([at(2026, 4, 13, 18), at(2026, 4, 14, 9), at(2026, 4, 18, 9)]);
    expect(sendPresets(new Date(2026, 4, 17, 20)).map((p) => p.label)).toEqual(['Tomorrow morning']); // Sunday night
  });
});

describe('people', () => {
  test('splits headers with commas and quotes in names', () => {
    const people = parsePeople('"Rao, Maya" <maya@x.com>, bo@x.com, Ana <ana@x.com>');
    expect(people).toEqual([
      { name: 'Rao, Maya', email: 'maya@x.com' },
      { name: '', email: 'bo@x.com' },
      { name: 'Ana', email: 'ana@x.com' },
    ]);
    expect(parsePeople(people.map(formatPerson).join(', '))).toEqual(people);
  });

  test('recognises addresses', () => {
    expect(['a@b.co', 'a.b+c@d-e.org'].every(isAddress)).toBe(true);
    expect(['John', 'a@b', 'a b@c.com', 'a@b.com,'].some(isAddress)).toBe(false);
  });
});

describe('email content', () => {
  test('removes anything that could run or phish', () => {
    const doc = emailDocument(
      `<p onclick="x()">Hi</p><script>x()</script><form action="//evil"><input></form>
       <a href="javascript:x()">link</a><img src="cid:logo"><img src="/api/auth/logout"><img src="https://x.com/a.png"><iframe src="//evil"></iframe>`
    );
    expect(doc).toContain('Hi');
    expect(doc).toContain('https://x.com/a.png');
    expect(doc).not.toMatch(/onclick|<script|<form|<input|javascript:|cid:|logout|<iframe/);
    expect(doc).toContain("default-src 'none'");
  });

  test('turns HTML into readable text', () => {
    expect(htmlToText('<style>p{}</style><p>Hi&nbsp;Ana,</p><p>One<br>Two</p>')).toBe('Hi Ana,\nOne\nTwo');
  });

  test('does not stack subject prefixes', () => {
    expect(prefixSubject('Re', 'RE: Plans')).toBe('RE: Plans');
    expect(prefixSubject('Fwd', 'Re: Plans')).toBe('Fwd: Re: Plans');
  });
});

describe('drafts', () => {
  const message = {
    id: 'm1', from: 'Ana <ana@x.com>', replyTo: '', to: 'me@x.com, Bo <bo@x.com>', cc: 'Cy <cy@x.com>, ana@x.com',
    subject: 'Plans', text: 'Are you free?', html: '', date: at(2026, 4, 13),
  };

  test('reply and reply all address the right people', () => {
    expect(replyDraft(message, 'me@x.com').to[0].email).toBe('ana@x.com');
    expect(replyDraft(message, 'me@x.com').cc).toEqual([]);
    expect(replyDraft(message, 'me@x.com', true).cc.map((p) => p.email)).toEqual(['bo@x.com', 'cy@x.com']);
    expect(replyDraft({ ...message, replyTo: 'list@x.com' }, 'me@x.com').to[0].email).toBe('list@x.com');
    const ownMail = { ...message, from: 'Me <me@x.com>', to: 'Bo <bo@x.com>', cc: '' };
    expect(replyDraft(ownMail, 'me@x.com').to.map((p) => p.email)).toEqual(['bo@x.com']);
    expect(replyDraft(message, 'me@x.com').quoted).toContain('> Are you free?');
  });

  test('assistant changes keep recipients, the reply subject and an undo step', () => {
    const draft = { ...replyDraft(message, 'me@x.com'), body: 'Old' };
    const person = (label, matches) => ({ label, relation: null, matches });
    const next = applyAssistant(draft, {
      subject: 'Something else', body: 'New',
      people: {
        to: [person('Ana', [{ name: 'Ana', email: 'ANA@x.com' }])],
        cc: [person('Priya', [{ email: 'p1@x.com' }, { email: 'p2@x.com' }])],
        bcc: [],
      },
    }, 'say yes');
    expect(next.to).toHaveLength(1);
    expect(next.cc[0]).toMatchObject({ label: 'Priya', matches: [{}, {}] });
    expect(next).toMatchObject({ subject: 'Re: Plans', body: 'New', previous: { body: 'Old' }, heard: 'say yes' });
  });

  test('people the assistant repeats are not added or questioned again', () => {
    const priyas = [{ name: 'Priya Shah', email: 'shah@x.com' }, { name: 'Priya Nair', email: 'nair@x.com' }];
    const draft = { ...emptyDraft(), to: [{ ...priyas[1], relation: null }, { name: 'Zed Quill', email: 'zed@x.com' }] };
    const people = (...to) => ({ subject: 'S', body: 'B', people: { to, cc: [], bcc: [] } });
    const person = (label, matches) => ({ label, relation: null, matches });
    const same = applyAssistant(draft, people(person('Priya', priyas), person('Zed', [])), 'shorter');
    expect(same.to).toEqual(draft.to);
    const added = applyAssistant(draft, people(person('Priya Shah', [priyas[0]]), person('Ana', [])), 'add them');
    expect(added.to.slice(2)).toEqual([{ ...priyas[0], relation: null }, person('Ana', [])]);
  });

  test('are kept per account, and only when they hold something', () => {
    const sendAt = new Date(2026, 5, 1);
    saveDraft('me@x.com', { ...emptyDraft(), body: 'Hello', sendAt, files: [{ name: 'a' }] });
    expect(loadDraft('me@x.com')).toMatchObject({ body: 'Hello', sendAt, files: [] });
    expect(loadDraft('someone@else.com')).toBeNull();
    saveDraft('me@x.com', emptyDraft());
    expect(loadDraft('me@x.com')).toBeNull();
    expect(hasContent(replyDraft(message, 'me@x.com'))).toBe(false);
  });
});

test('routes survive a round trip through the URL', () => {
  const routes = [
    { folder: 'sent', search: '', messageId: 'a/b', composing: false },
    { folder: 'inbox', search: 'from:ana 50%', messageId: 'm1', composing: false },
    { folder: 'spam', search: '', messageId: null, composing: true },
  ];
  routes.forEach((route) => expect(parseHash(toHash(route))).toEqual(route));
  expect(parseHash('')).toEqual({ folder: 'inbox', search: '', messageId: null, composing: false });
  expect(parseHash('#/nonsense').folder).toBe('inbox');
});
