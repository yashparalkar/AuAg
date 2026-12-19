import { useMemo, useRef, useEffect } from 'react';
import { emailDocument } from '../lib/emailContent';

/** Shows an email's HTML in a sandbox: no scripts, and its styles can't reach the app. */
export default function EmailBody({ html }) {
  const frame = useRef(null);
  const observer = useRef(null);
  const srcDoc = useMemo(() => emailDocument(html), [html]);

  const fit = () => {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    const resize = () => {
      if (!frame.current) return;
      // Newsletters are often a fixed 600px wide; shrink them to fit a phone.
      const root = doc.documentElement;
      doc.body.style.zoom = 1;
      doc.body.style.zoom = Math.max(0.5, Math.min(1, root.clientWidth / root.scrollWidth));
      frame.current.style.height = `${root.offsetHeight + 16}px`;
    };
    resize();
    observer.current?.disconnect();
    observer.current = new ResizeObserver(resize);
    observer.current.observe(doc.body);
  };

  useEffect(() => () => observer.current?.disconnect(), []);

  return (
    <iframe
      ref={frame}
      title="Email content"
      srcDoc={srcDoc}
      onLoad={fit}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      className="block h-40 w-full rounded-lg bg-white dark:p-3"
    />
  );
}
