'use client';

import { ArrowUpRight, Link2, X } from 'lucide-react';
import { useState } from 'react';
import FileDropZone from '@/components/FileDropZone';
import TransferFileRow from '@/components/TransferFileRow';
import type { PeerLink } from '@/hooks/usePeerLink';
import { formatBytes, totalBytes } from '@/lib/transfer';

// Shown to both devices while they are connected. Either one can send.
export default function ConnectedPanel({ peer }: { peer: PeerLink }) {
  const [files, setFiles] = useState<File[]>([]);
  const { link } = peer;
  if (link.state !== 'connecting' && link.state !== 'connected') return null;

  const sending = peer.transfers.some(({ direction, status }) =>
    direction === 'out' && status !== 'complete' && status !== 'failed',
  );
  const fileCount = `${files.length} ${files.length === 1 ? 'file' : 'files'}`;

  return (
    <>
      <section className="transfer-panel flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="flex items-center gap-2 font-medium">
          <Link2 size={18} className={link.state === 'connected' ? 'text-success' : 'text-warning'} aria-hidden="true" />
          {link.state === 'connected' ? `Connected to ${link.name}` : `Connecting to ${link.name}…`}
        </p>
        <button type="button" className="transfer-button transfer-button-secondary text-danger" onClick={peer.disconnect}>
          Disconnect
        </button>
      </section>

      {link.state === 'connected' && (
        <section className="transfer-panel" aria-labelledby="queued-files">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="queued-files" className="font-semibold">Send files</h2>
            {files.length > 0 && (
              <p className="text-xs text-muted" aria-live="polite">{fileCount} · {formatBytes(totalBytes(files))}</p>
            )}
          </div>
          <FileDropZone onFilesSelected={(selection) => {
            const added = Array.from(selection);
            setFiles((previous) => [...previous, ...added]);
          }}>
            {files.length > 0 && (
              <ul className="mt-2 max-h-64 divide-y divide-outline overflow-y-auto" aria-label="Selected files">
                {files.map((file, index) => (
                  <TransferFileRow file={file} key={`${file.name}-${file.lastModified}-${index}`}>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      className="transfer-button size-11 shrink-0 p-0 text-muted enabled:hover:bg-background"
                      onClick={() => setFiles((previous) => previous.filter((_, position) => position !== index))}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </TransferFileRow>
                ))}
              </ul>
            )}
          </FileDropZone>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted">{sending ? 'You can send more when the current files finish.' : ''}</p>
            <button
              type="button"
              className="transfer-button transfer-button-primary"
              disabled={sending || files.length === 0}
              onClick={() => {
                void peer.offerFiles(files);
                setFiles([]);
              }}
            >
              {files.length ? `Send ${fileCount}` : 'Send files'}
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}
    </>
  );
}
