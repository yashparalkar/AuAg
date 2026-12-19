import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ArrowUp, Mic, Square, X } from 'lucide-react';
import { transcribe } from '../api';
import { useRecorder } from '../hooks/useRecorder';

const BARS = 90;

/** Speech is silver, silence is golden: bars turn silver while you're talking. */
function Waveform({ getLevel }) {
  const bars = useRef([]);
  useEffect(() => {
    const levels = new Array(BARS).fill(0);
    let frame;
    let last = 0;
    const draw = (time) => {
      frame = requestAnimationFrame(draw);
      if (time - last < 50) return;
      last = time;
      levels.push(getLevel());
      levels.shift();
      levels.forEach((level, i) => {
        const bar = bars.current[i];
        bar.style.height = `${Math.max(3, level * 28)}px`;
        bar.style.backgroundColor = `rgb(var(--${level > 0.08 ? 'silver' : 'gold'}))`;
      });
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [getLevel]);

  return (
    <div className="flex h-8 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden" aria-hidden="true">
      {Array.from({ length: BARS }, (_, i) => (
        <span key={i} ref={(el) => (bars.current[i] = el)} className="w-[3px] shrink-0 rounded-full" />
      ))}
    </div>
  );
}

function Timer() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="text-sm tabular-nums text-white/70">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}

const round = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors';

/**
 * Where you talk to Echo. `onInstruction(text)` does the work; if it rejects, the
 * text stays in the box so nothing has to be said twice.
 */
const EchoBar = forwardRef(function EchoBar({ placeholder, onInstruction, onError }, ref) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(null);

  const submit = async (instruction) => {
    setBusy('Writing…');
    setText(instruction);
    try {
      await onInstruction(instruction);
      setText('');
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(null);
    }
  };

  const recorder = useRecorder({
    onError,
    onRecorded: async (blob) => {
      setBusy('Transcribing…');
      try {
        await submit(await transcribe(blob));
      } catch (error) {
        setBusy(null);
        onError(error.message);
      }
    },
  });

  const { isRecording, start, stop, cancel } = recorder;
  useImperativeHandle(ref, () => ({ toggle: () => !busy && (isRecording ? stop() : start()) }), [busy, isRecording, start, stop]);

  useEffect(() => {
    if (!isRecording) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      cancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isRecording, cancel]);

  return (
    <form
      aria-label="Voice assistant"
      className="focus-host mx-auto flex h-14 w-full max-w-3xl items-center gap-2 rounded-full border border-bar-line bg-bar pl-2 pr-2 text-white shadow-lg shadow-black/15 focus-within:ring-2 focus-within:ring-gold"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() && !busy) submit(text.trim());
      }}
    >
      {isRecording ? (
        <>
          <button type="button" aria-label="Cancel recording" onClick={cancel} className={`${round} text-white/70 hover:bg-white/10 hover:text-white`}>
            <X className="h-5 w-5" />
          </button>
          <Waveform getLevel={recorder.getLevel} />
          <Timer />
          <button type="button" autoFocus onClick={stop} className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-gold px-4 text-sm font-semibold text-ink hover:bg-gold/85">
            <Square className="h-3.5 w-3.5 fill-current" /> Done
          </button>
        </>
      ) : busy ? (
        <div role="status" className="flex min-w-0 flex-1 items-center gap-3 px-3">
          <span className="flex items-center gap-[3px]" aria-hidden="true">
            {[0, 150, 300].map((delay) => (
              <span key={delay} className="h-4 w-[3px] animate-pulse rounded-full bg-gold" style={{ animationDelay: `${delay}ms` }} />
            ))}
          </span>
          <span className="shrink-0 text-sm font-semibold">{busy}</span>
          {text && <span className="truncate text-sm text-white/60">{text}</span>}
        </div>
      ) : (
        <>
          <button type="button" aria-label="Speak" title="Speak (v)" onClick={start} className={`${round} bg-gold text-ink hover:bg-gold/85`}>
            <Mic className="h-5 w-5" />
          </button>
          <input
            aria-label={placeholder}
            placeholder={placeholder}
            value={text}
            maxLength={4000}
            onChange={(event) => setText(event.target.value)}
            className="h-full min-w-0 flex-1 bg-transparent px-1 text-[15px] text-white placeholder:text-white/60 focus:outline-none"
          />
          {text.trim() && (
            <button type="submit" aria-label="Write it" className={`${round} bg-white/15 hover:bg-white/25`}>
              <ArrowUp className="h-5 w-5" />
            </button>
          )}
        </>
      )}
    </form>
  );
});

export default EchoBar;
