// Every call to the backend goes through here.

const BASE = (process.env.REACT_APP_API_BASE || 'http://localhost:5001/api').replace(/\/$/, '');

let onSignedOut = () => {};
export const setSignedOutHandler = (handler) => {
  onSignedOut = handler;
};

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(BASE + path, { credentials: 'include', ...options });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error("Can't reach Echo Mail. Check your connection and try again.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if (response.status === 401) onSignedOut();
    throw new Error(body.error || 'Something went wrong. Please try again.');
  }
  return response;
}

const getJson = async (path, options) => (await request(path, options)).json();

const postJson = (path, data) =>
  getJson(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

const postForm = (path, fields) => {
  const form = new FormData();
  fields.forEach(([name, value, filename]) =>
    filename ? form.append(name, value, filename) : form.append(name, value)
  );
  return getJson(path, { method: 'POST', body: form });
};

const query = (params) =>
  new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();

export const signInUrl = `${BASE}/auth/google/login`;
export const getSession = () => getJson('/auth/status');
export const signOut = () => getJson('/auth/logout', { method: 'POST' });

export function listMessages({ folder, search, pageToken }) {
  if (folder === 'scheduled') return getJson('/scheduled/messages');
  return getJson(
    `/inbox/messages?${query({ label: search ? '' : folder.toUpperCase(), q: search, pageToken })}`
  );
}

export const getMessage = async (id, options) =>
  (await getJson(`/inbox/message/${encodeURIComponent(id)}`, options)).message;

export const messageAction = (id, action) =>
  getJson(`/inbox/message/${encodeURIComponent(id)}/${action}`, { method: 'POST' });

export const getAttachment = async ({ messageId, id, filename }) =>
  (
    await request(`/email/attachment?${query({ messageId, attachmentId: id, filename })}`)
  ).blob();

export const cancelScheduled = (id) =>
  getJson(`/scheduled/messages/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const searchContacts = async (q, signal) =>
  (await getJson(`/contacts/search?${query({ q })}`, { signal })).contacts;

export const summarize = (text) => postJson('/email/summarize', { text });
export const writeDraft = (data) => postJson('/assistant/draft', data);

export const transcribe = async (blob) =>
  (await postForm('/audio/transcribe', [['audio', blob, 'recording']])).text;

export const sendEmail = (fields, files) =>
  postForm('/email/send', [
    ...Object.entries(fields).filter(([, value]) => value),
    ...files.map((file) => ['attachments', file, file.name]),
  ]);
