# Echo Mail

Echo Mail is a voice-first client for Gmail. Say what you want to send, and it writes the email, finds the right person in your contacts, and sends it once you've checked it.

Try it: https://auag-assistant.vercel.app/

![A drafted email, with the spoken instruction shown above it](assets/compose.png)

<table>
  <tr>
    <td width="72%"><img src="assets/summary.png" alt="An open email with its summary and a list of what it asks for" /></td>
    <td><img src="assets/phone.png" alt="On a phone, asking which of two contacts was meant" /></td>
  </tr>
</table>

## What it does

- **Write by voice or text.** One bar is always on screen. From the inbox it starts an email, on an open email it writes the reply, and in a draft it makes changes ("shorter", "cc Sam"). Every change can be undone.
- **Finds people.** "Priya" is matched against your Google contacts. If there are two, it asks which one.
- **Remembers relationships.** Once you've sent something to "my manager", it knows who that is next time.
- **Summarizes** an email and lists what it asks you to do.
- **Sends later**, with a list of what's waiting so you can cancel it.
- **Gathers attachments** from the whole conversation, with previews for pictures.
- **Covers everyday email:** reply, reply all, forward, search, archive, trash and spam.

Shortcuts: `v` speak, `c` new message, `r` reply, `e` archive, `/` search, `Esc` back, `⌘/Ctrl + Enter` send.

## Signing in

This is an academic project, so Google shows an "unverified app" warning. Choose **Advanced**, then **Go to auag.onrender.com (unsafe)**.

### Your data

- Email stays in Gmail. The server fetches it when you open it and doesn't keep a copy.
- Recordings go to AssemblyAI to be transcribed. Text goes to OpenAI, directly or through AICredits, only when you ask for a draft, reply or summary.
- Firestore stores your name and email address, the relationships you've mentioned, and, for scheduled emails, the recipient, subject, send time and an encrypted Google token. The token is deleted once the email is sent, cancelled or fails.

You can revoke access at any time in your Google Account settings.

## Running it locally

You need Python 3.10+, Node.js, and the keys described below.

**Backend**, on http://localhost:5001:

```bash
cd backend
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # then fill it in
python app.py
```

**Frontend**, on http://localhost:3000:

```bash
cd frontend
npm install
npm start
```

### Keys

All of these go in `backend/.env`. [`.env.example`](backend/.env.example) describes each one.

| Setting | Where to get it |
| --- | --- |
| `FLASK_SECRET_KEY` | Any long random string |
| `AICREDITS_API_KEY` | [aicredits.in](https://aicredits.in/). Or set `OPENAI_API_KEY` to use [OpenAI](https://platform.openai.com/) directly |
| `ASSEMBLYAI_API_KEY` | [assemblyai.com](https://www.assemblyai.com/) |
| `GOOGLE_OAUTH_CREDENTIALS` | [Google Cloud Console](https://console.cloud.google.com/), see below |
| `FIREBASE_CREDENTIALS` | Firebase service account. Optional: without it, scheduling and remembered relationships are off |

For Google:

1. Create a project and enable the **Gmail API** and **People API**.
2. Under **APIs & Services → Credentials**, create an **OAuth client ID** of type **Web application**.
3. Add `http://localhost:5001/auth/google/callback` as an authorized redirect URI.
4. Download the JSON. Put it on one line in `GOOGLE_OAUTH_CREDENTIALS`, or save it as `backend/credentials.json`.

### Tests

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest
cd frontend && npm test
```

The backend tests run the real Google client library against an in-memory Gmail, so they need no keys.

## Deploying

- **Backend:** run `gunicorn wsgi:app` from `backend/`, with the settings above. Leave `APP_ENV` unset, and set `FRONTEND_URL` if the frontend isn't at `auag-assistant.vercel.app`.
- **Frontend:** set `REACT_APP_API_BASE` to the backend's URL followed by `/api`, then `npm run build`.

Deploy both together, because they share an API.

Two limits to know about:

- Scheduled emails are sent by the backend process. If the host puts it to sleep, they go out when it next wakes.
- The frontend and backend are on different domains, so browsers that block third-party cookies (Safari, for one) can't stay signed in. Serving both from one domain fixes this.

## How it's built

```
backend/            Flask
  app.py            App setup, cross-site protection, error handling
  routes/           HTTP endpoints: auth, mail, assistant
  google_auth_web.py  Sign-in and encrypted credentials
  gmail_client.py   Reading, building and sending email
  contacts.py       Matching names and relationships to addresses
  ai.py             Talks to the language model
  email_writer.py   Drafting and revising
  email_summarizer.py
  transcriber.py    Speech to text (AssemblyAI)
  scheduler.py      Sends scheduled emails when due
  store.py          Firestore
frontend/src/       React and Tailwind
  api.js            Every backend call
  components/  hooks/  lib/
```

## License

MIT
