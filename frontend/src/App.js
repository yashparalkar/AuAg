import { useCallback, useEffect, useState } from 'react';
import { getSession, setSignedOutHandler, signOut } from './api';
import Mail from './components/Mail';
import Mark from './components/Mark';
import SignIn from './components/SignIn';

const SLOW_START_MS = 4000;

function Starting() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_START_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status" className="flex h-full flex-col items-center justify-center gap-5 px-6 text-center">
      <Mark className="h-12 w-12 animate-pulse" />
      <p className="h-5 text-sm text-muted">{isSlow ? 'Waking up the server. This can take up to a minute.' : <span className="sr-only">Loading</span>}</p>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState({ status: 'checking' });
  const [signInFailed] = useState(() => new URLSearchParams(window.location.search).get('signin') === 'failed');

  const check = useCallback(async () => {
    setSession({ status: 'checking' });
    try {
      const { authenticated, ...user } = await getSession();
      setSession(authenticated ? { status: 'in', user } : { status: 'out' });
    } catch (error) {
      setSession({ status: 'error', error: error.message });
    }
  }, []);

  useEffect(() => {
    setSignedOutHandler(() => setSession({ status: 'out', notice: 'Your session ended. Sign in again to carry on.' }));
    if (signInFailed) window.history.replaceState(null, '', window.location.pathname);
    check();
  }, [check, signInFailed]);

  const leave = async () => {
    try {
      await signOut();
      // Dropping <Mail> also drops every email held in memory.
      setSession({ status: 'out' });
      window.history.replaceState(null, '', window.location.pathname);
    } catch (error) {
      setSession({ status: 'error', error: error.message });
    }
  };

  if (session.status === 'checking') return <Starting />;
  if (session.status === 'in') return <Mail user={session.user} onSignOut={leave} />;
  if (session.status === 'out') return <SignIn notice={session.notice || (signInFailed && 'Google sign-in didn’t finish. Please try again.')} />;
  return (
    <div role="alert" className="flex h-full flex-col items-center justify-center gap-5 px-6 text-center">
      <Mark className="h-12 w-12" />
      <p>{session.error}</p>
      <button type="button" className="btn-primary" onClick={check}>Try again</button>
    </div>
  );
}
