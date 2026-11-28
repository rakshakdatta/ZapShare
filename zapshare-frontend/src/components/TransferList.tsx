'use client';

import { Download, FolderDown } from 'lucide-react';
import { useState } from 'react';
import ProgressBar from '@/components/ProgressBar';
import TransferFileRow from '@/components/TransferFileRow';
import type { PeerLink, Transfer } from '@/hooks/usePeerLink';
import { folderPicker } from '@/lib/file-transfer';
import { formatBytes, totalBytes } from '@/lib/transfer';

// Files the other device wants to send. The user picks which ones to take.
function Offer({ transfer, peer }: { transfer: Transfer; peer: PeerLink }) {
  const [chosen, setChosen] = useState(() => new Set(transfer.files.map((_, index) => index)));
  const [error, setError] = useState('');
  const canPickFolder = typeof folderPicker() === 'function';
  const size = totalBytes(transfer.files.filter((_, index) => chosen.has(index)));

  function toggle(index: number) {
    setChosen((previous) => {
      const next = new Set(previous);
      if (!next.delete(index)) next.add(index);
      return next;
    });
  }

  async function saveToFolder() {
    const pickFolder = folderPicker();
    if (!pickFolder) return;
    try {
      const directory = await pickFolder.call(window, { mode: 'readwrite' });
      await peer.respondFiles(transfer.id, [...chosen], directory);
    } catch (failure) {
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) {
        setError('Could not open that folder. Try another folder or accept as a download.');
      }
    }
  }

  return (
    <article className="transfer-panel">
      <h3 className="font-semibold">Incoming files</h3>
      <p className="mt-1 text-sm text-muted">
        {chosen.size} of {transfer.files.length} selected · {formatBytes(size)}
      </p>
      <ul className="mt-2 max-h-64 divide-y divide-outline overflow-y-auto">
        {transfer.files.map((file, index) => (
          <TransferFileRow key={index} file={file}>
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-accent"
              checked={chosen.has(index)}
              onChange={() => toggle(index)}
              aria-label={`Receive ${file.name}`}
            />
          </TransferFileRow>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="transfer-button transfer-button-primary"
          disabled={chosen.size === 0}
          onClick={() => void peer.respondFiles(transfer.id, [...chosen])}
        >
          Accept selected
        </button>
        {canPickFolder && (
          <button
            type="button"
            className="transfer-button transfer-button-secondary"
            disabled={chosen.size === 0}
            onClick={() => void saveToFolder()}
          >
            <FolderDown size={16} aria-hidden="true" />
            Save to folder
          </button>
        )}
        <button
          type="button"
          className="transfer-button transfer-button-secondary"
          onClick={() => void peer.respondFiles(transfer.id, [])}
        >
          Decline all
        </button>
      </div>
    </article>
  );
}

const statusLabels = {
  out: { offered: 'Waiting for the other device to accept…', active: 'Sending…', confirming: 'Finishing…', complete: 'Sent', failed: 'Not sent' },
  in: { offered: 'Waiting for your answer', active: 'Receiving…', confirming: 'Finishing…', complete: 'Received', failed: 'Not received' },
};

function Item({ transfer, peer }: { transfer: Transfer; peer: PeerLink }) {
  const size = totalBytes(transfer.files);
  const running = transfer.status === 'offered' || transfer.status === 'active';
  const progress = transfer.status === 'complete' ? 100 : size ? (transfer.bytes / size) * 100 : 0;
  // Incoming files get a download link as each one arrives.
  const showReceived = transfer.direction === 'in' && transfer.received.length > 0;

  return (
    <article className="transfer-panel space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p role="status" className={`font-medium ${transfer.status === 'complete' ? 'text-success' : ''}`}>
            {statusLabels[transfer.direction][transfer.status]}
          </p>
          <p className="mt-0.5 text-xs text-muted">{formatBytes(transfer.bytes)} of {formatBytes(size)}</p>
        </div>
        {running && (
          <button type="button" className="transfer-button transfer-button-secondary" onClick={() => peer.cancelFiles(transfer.id)}>
            Cancel
          </button>
        )}
      </div>
      {transfer.status !== 'failed' && <ProgressBar progress={progress} />}
      {transfer.note && <p role="alert" className="text-sm text-danger">{transfer.note}</p>}
      <ul className="max-h-64 divide-y divide-outline overflow-y-auto">
        {showReceived
          ? transfer.received.map((file, index) => (
            <TransferFileRow key={index} file={file}>
              {file.url ? (
                <a
                  className="transfer-link inline-flex min-h-11 shrink-0 items-center gap-1.5"
                  href={file.url}
                  download={file.name}
                  aria-label={`Download ${file.name}`}
                >
                  <Download size={16} aria-hidden="true" />
                  Download
                </a>
              ) : (
                <span className="shrink-0 text-xs text-success">Saved</span>
              )}
            </TransferFileRow>
          ))
          : transfer.files.map((file, index) => <TransferFileRow key={index} file={file} />)}
      </ul>
    </article>
  );
}

export default function TransferList({ peer }: { peer: PeerLink }) {
  if (peer.transfers.length === 0) return null;
  const finished = peer.transfers.some(({ status }) => status === 'complete' || status === 'failed');

  return (
    <section className="space-y-3" aria-label="Transfers">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Transfers</h2>
        {finished && (
          <button type="button" className="transfer-link min-h-11" onClick={peer.clearFinished}>
            Clear finished
          </button>
        )}
      </div>
      {peer.transfers.map((transfer) =>
        transfer.direction === 'in' && transfer.status === 'offered'
          ? <Offer key={transfer.id} transfer={transfer} peer={peer} />
          : <Item key={transfer.id} transfer={transfer} peer={peer} />,
      )}
    </section>
  );
}
