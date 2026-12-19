import { useEffect, useState } from 'react';
import { Download, File, FileImage, FileSpreadsheet, FileText } from 'lucide-react';
import { getAttachment } from '../api';
import { fileSize } from '../lib/emailContent';

const PREVIEW_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;

const canPreview = ({ mimeType, size }) => PREVIEW_TYPES.includes(mimeType) && size <= MAX_PREVIEW_BYTES;

function iconFor({ mimeType, filename }) {
  if (mimeType.startsWith('image/')) return FileImage;
  if (/sheet|excel|csv/.test(mimeType) || /\.(xlsx?|csv)$/i.test(filename)) return FileSpreadsheet;
  if (/pdf|word|document|text/.test(mimeType) || /\.(pdf|docx?|txt)$/i.test(filename)) return FileText;
  return File;
}

function Preview({ attachment }) {
  const [url, setUrl] = useState(null);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    let objectUrl;
    let isCurrent = true;
    getAttachment(attachment)
      .then((blob) => {
        if (!isCurrent) return;
        objectUrl = URL.createObjectURL(new Blob([blob], { type: attachment.mimeType }));
        setUrl(objectUrl);
      })
      .catch(() => isCurrent && setHasFailed(true)); // It can still be downloaded.
    return () => {
      isCurrent = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment]);

  if (hasFailed) return null;
  return (
    <span className={`block h-32 w-full overflow-hidden bg-canvas ${url ? '' : 'animate-pulse'}`}>
      {url && <img src={url} alt="" onError={() => setHasFailed(true)} className="h-full w-full object-cover" />}
    </span>
  );
}

function Files({ label, attachments, onError }) {
  const [downloading, setDownloading] = useState(null);

  const download = async (attachment) => {
    setDownloading(attachment.id);
    try {
      const url = URL.createObjectURL(await getAttachment(attachment));
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      onError(error.message);
    } finally {
      setDownloading(null);
    }
  };

  // Pictures first, so the previews line up.
  const ordered = [...attachments].sort((a, b) => canPreview(b) - canPreview(a));
  return (
    <ul className="flex flex-wrap items-end gap-2" aria-label={label}>
      {ordered.map((attachment) => {
        const Icon = iconFor(attachment);
        const isPicture = canPreview(attachment);
        return (
          <li key={`${attachment.messageId}-${attachment.id}`} className={isPicture ? 'w-52' : 'max-w-full'}>
            <button
              type="button"
              onClick={() => download(attachment)}
              disabled={downloading === attachment.id}
              className="block w-full overflow-hidden rounded-lg border border-line text-left text-sm hover:bg-hover disabled:opacity-50"
            >
              {isPicture && <Preview attachment={attachment} />}
              <span className="flex items-center gap-2.5 px-3 py-2">
                <Icon className="h-4 w-4 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate font-medium">{attachment.filename}</span>
                <span className="shrink-0 text-muted">{fileSize(attachment.size)}</span>
                <Download className="h-4 w-4 shrink-0 text-muted" />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** This email's files, then any from the rest of the conversation. */
export default function Attachments({ message, onError }) {
  const { attachments, conversationAttachments } = message;
  return (
    <>
      {attachments.length > 0 && (
        <div className="mt-6">
          <Files label="Attachments" attachments={attachments} onError={onError} />
        </div>
      )}
      {conversationAttachments.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-2 text-sm font-semibold text-muted">Elsewhere in this conversation</h2>
          <Files label="Elsewhere in this conversation" attachments={conversationAttachments} onError={onError} />
        </div>
      )}
    </>
  );
}
