import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';

const MESSAGE = { id: 'm1', from: 'Ana Li <ana@x.com>', to: 'me@x.com', subject: 'Dinner?', snippet: 'Thursday?', date: Date.now(), isUnread: true };
let routes;

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  sessionStorage.clear();
  window.location.hash = '';
  window.IntersectionObserver = class { observe() {} disconnect() {} };
  routes = {
    '/auth/status': () => reply(200, { authenticated: true, email: 'me@x.com', name: 'Maya', picture: '', canSchedule: true }),
    '/inbox/messages': () => reply(200, { messages: [MESSAGE], nextPageToken: null }),
  };
  global.fetch = jest.fn(async (url, options) => {
    const path = Object.keys(routes).find((key) => url.includes(key));
    if (!path) throw new TypeError(`No route for ${url}`);
    return routes[path](options);
  });
});

test('shows sign-in when signed out', async () => {
  routes['/auth/status'] = () => reply(200, { authenticated: false });
  render(<App />);
  expect(await screen.findByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', expect.stringMatching(/\/auth\/google\/login$/));
});

test('a server that cannot be reached is not mistaken for being signed out', async () => {
  const working = routes['/auth/status'];
  routes['/auth/status'] = () => { throw new TypeError('Failed to fetch'); };
  render(<App />);
  expect(await screen.findByText(/Can't reach Echo Mail/)).toBeInTheDocument();
  routes['/auth/status'] = working;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Dinner?')).toBeInTheDocument();
});

test('a draft survives the session ending', async () => {
  const { unmount } = render(<App />);
  await screen.findByText('Dinner?');
  fireEvent.click(screen.getByRole('button', { name: /New message/ }));
  fireEvent.change(await screen.findByLabelText('Message'), { target: { value: 'Half-written thought' } });

  routes['/inbox/messages'] = () => reply(401, { error: 'Please sign in again.' });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText(/Your session ended/)).toBeInTheDocument();
  unmount();

  routes['/inbox/messages'] = () => reply(200, { messages: [MESSAGE], nextPageToken: null });
  render(<App />);
  expect(await screen.findByLabelText('Message')).toHaveValue('Half-written thought');
});

test('asks which contact was meant, and sends to the one chosen', async () => {
  let sent;
  routes['/assistant/draft'] = () => reply(200, {
    subject: 'Lunch', body: 'Hi Priya',
    people: { to: [{ label: 'Priya', relation: 'manager', matches: [{ name: 'Priya Shah', email: 'shah@x.com' }, { name: 'Priya Nair', email: 'nair@x.com' }] }], cc: [], bcc: [] },
  });
  routes['/email/send'] = ({ body }) => { sent = Object.fromEntries(body.entries()); return reply(200, { success: true }); };
  render(<App />);
  await screen.findByText('Dinner?');
  fireEvent.change(screen.getByLabelText('Tell Echo what to write'), { target: { value: 'ask Priya to lunch' } });
  fireEvent.submit(screen.getByRole('form', { name: 'Voice assistant' }));

  expect(await screen.findByText('Which Priya?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Choose an address for “Priya” first.');
  expect(sent).toBeUndefined();

  fireEvent.click(screen.getByRole('button', { name: /Priya Nair/ }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send' })));
  await waitFor(() => expect(sent).toMatchObject({ to: '"Priya Nair" <nair@x.com>', subject: 'Lunch', body: 'Hi Priya' }));
  expect(JSON.parse(sent.relations)).toEqual({ 'nair@x.com': 'manager' });
  expect(await screen.findByText('Sent to Priya Nair')).toBeInTheDocument();
});
