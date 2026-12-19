import { signInUrl } from '../api';
import Mark from './Mark';

const WAVE = [5, 9, 16, 30, 22, 40, 58, 34, 48, 66, 42, 26, 52, 36, 18, 28, 12, 7];

function GoogleLogo() {
  return (
    <svg viewBox="0 0 18 18" className="h-[18px] w-[18px]" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.97 10.71a5.41 5.41 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.96l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}

/** The logo at full size, showing what the app does: voice in, email out. */
function Demonstration() {
  return (
    <div className="hidden grid-cols-2 grid-rows-2 lg:grid" aria-hidden="true">
      <div className="flex items-center justify-center gap-1.5 bg-gradient-to-br from-[#c7922b] via-[#eec55c] to-[#d6a53c]">
        {WAVE.map((height, i) => (
          <span key={i} className="w-1.5 rounded-full bg-[#16171a]" style={{ height: height * 1.6 }} />
        ))}
      </div>
      <div className="flex items-end bg-[#16171a] p-8 xl:p-10">
        <p className="text-balance text-2xl font-medium leading-snug text-[#eef0f1] xl:text-[28px]">
          “Tell Priya I’m out Monday to Wednesday, and that Bo is covering.”
        </p>
      </div>
      <div className="bg-[#16171a]" />
      <div className="overflow-hidden bg-gradient-to-br from-[#eef0f1] to-[#aab0b4] p-8 text-[15px] leading-relaxed text-[#16171a] xl:p-10">
        <p className="font-semibold">Out of office, Monday to Wednesday</p>
        <p className="mt-4">Hi Priya,</p>
        <p className="mt-3">I’ll be out from Monday to Wednesday. Bo is covering for me while I’m away.</p>
        <p className="mt-3">Thanks,<br />Maya</p>
      </div>
    </div>
  );
}

export default function SignIn({ notice }) {
  return (
    <main className="grid min-h-full bg-surface lg:grid-cols-[minmax(26rem,2fr)_3fr]">
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-14">
        <div className="mx-auto w-full max-w-sm lg:mx-0">
          <div className="flex items-center gap-3">
            <Mark className="h-9 w-9" />
            <span className="text-lg font-bold">Echo Mail</span>
          </div>
          <h1 className="mt-10 text-balance text-4xl font-bold leading-[1.1] tracking-tight">Say it, and it’s written.</h1>
          <p className="mt-4 text-[17px] leading-relaxed text-muted">
            Echo Mail turns what you say into a finished email, finds the right person in your contacts, and sends it from your Gmail.
          </p>
          {notice && (
            <p role="alert" className="mt-6 rounded-lg bg-danger-wash px-4 py-3 text-sm text-danger">
              {notice}
            </p>
          )}
          <a href={signInUrl} className="btn-primary mt-8 h-12 w-full text-[15px]">
            <span className="rounded-full bg-white p-1"><GoogleLogo /></span>
            Continue with Google
          </a>
          <div className="mt-8 space-y-3 text-sm leading-relaxed text-muted">
            <p>
              Google will warn that this app isn’t verified, because it’s an academic project. To continue, choose <b className="font-semibold text-text">Advanced</b>, then the “Go to” link.
            </p>
            <p>Your recordings are transcribed by AssemblyAI. Emails go to OpenAI, directly or through AICredits, only when you ask for a draft, reply or summary.</p>
          </div>
        </div>
      </div>
      <Demonstration />
    </main>
  );
}
