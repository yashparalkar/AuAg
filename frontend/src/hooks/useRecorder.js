import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_SECONDS = 120;
// Safari records mp4; Chrome and Firefox record webm or ogg.
const FORMATS = ['audio/webm', 'audio/mp4', 'audio/ogg'];

const explain = (error) => {
  if (error.name === 'NotAllowedError')
    return 'Microphone access is blocked. Allow it in your browser settings, or type instead.';
  if (error.name === 'NotFoundError') return 'No microphone was found. You can type instead.';
  return "Recording couldn't start. You can type instead.";
};

/** Microphone recording. `getLevel()` is the current loudness, from 0 to 1. */
export function useRecorder({ onRecorded, onError }) {
  const [isRecording, setIsRecording] = useState(false);
  const session = useRef(null);
  const handlers = useRef({});
  handlers.current = { onRecorded, onError };

  const finish = useCallback((keep) => {
    const current = session.current;
    if (!current) return;
    session.current = null;
    current.keep = keep;
    clearTimeout(current.timer);
    if (current.recorder.state !== 'inactive') current.recorder.stop();
    current.stream.getTracks().forEach((track) => track.stop());
    current.audio.close();
    setIsRecording(false);
  }, []);

  const start = useCallback(async () => {
    if (session.current) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      handlers.current.onError("This browser can't record audio. You can type instead.");
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = FORMATS.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 512;
      audio.createMediaStreamSource(stream).connect(analyser);

      const chunks = [];
      const current = { recorder, stream, audio, analyser, samples: new Uint8Array(analyser.fftSize) };
      recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);
      recorder.onstop = () => {
        if (current.keep && chunks.length)
          handlers.current.onRecorded(new Blob(chunks, { type: (recorder.mimeType || mimeType).split(';')[0] }));
      };
      recorder.start();
      current.timer = setTimeout(() => finish(true), MAX_SECONDS * 1000);
      session.current = current;
      setIsRecording(true);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      handlers.current.onError(explain(error));
    }
  }, [finish]);

  const getLevel = useCallback(() => {
    const current = session.current;
    if (!current) return 0;
    current.analyser.getByteTimeDomainData(current.samples);
    const sum = current.samples.reduce((total, value) => total + (value - 128) ** 2, 0);
    return Math.min(1, (Math.sqrt(sum / current.samples.length) / 128) * 5);
  }, []);

  useEffect(() => () => finish(false), [finish]);

  return {
    isRecording,
    start,
    stop: useCallback(() => finish(true), [finish]),
    cancel: useCallback(() => finish(false), [finish]),
    getLevel,
  };
}
