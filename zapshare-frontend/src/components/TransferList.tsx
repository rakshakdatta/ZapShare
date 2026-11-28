'use client';

import { Check, CircleCheck, Download, FolderDown, X } from 'lucide-react';
import { useState } from 'react';
import ProgressBar from '@/components/ProgressBar';
import TransferFileRow, { FileIcon } from '@/components/TransferFileRow';
import type { PeerLink, Transfer } from '@/hooks/usePeerLink';
import { folderPicker } from '@/lib/file-transfer';
import { formatBytes, totalBytes } from '@/lib/transfer';

const count = (files: number) => `${files} ${files === 1 ? 'file' : 'files'}`;

// Files the other device wants to send. Tapping a row selects or clears it.
function Offer({ transfer, peer, from }: { transfer: Transfer; peer: PeerLink; from: string }) {
  const [chosen, setChosen] = useState(() => new Set(transfer.files.map((_, index) => index)));
  const [error, setError] = useState('');
  const canPickFolder = typeof folderPicker() === 'function';
  const size = totalBytes(transfer.files.filter((_, index) => chosen.has(index)));
  const all = chosen.size === transfer.files.length;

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
        setError('Could not open that folder. Try another folder or receive as downloads.');
      }
    }
  }

  return (
    <article className="transfer-panel overflow-hidden border-accent p-0 sm:p-0">
      <div className="flex items-start justify-between gap-3 p-4">
        <div>
          <h3 className="font-semibold wrap-anywhere">{from} is sending {count(transfer.files.length)}</h3>
          <p className="mt-0.5 text-xs text-muted">{chosen.size} selected · {formatBytes(size)}</p>
        </div>
        <button
          type="button"
          className="transfer-link min-h-11 shrink-0"
          onClick={() => setChosen(new Set(all ? [] : transfer.files.map((_, index) => index)))}
        >
          {all ? 'Select none' : 'Select all'}
        </button>
      </div>
      <ul className="max-h-72 overflow-y-auto">
        {transfer.files.map((file, index) => {
          const selected = chosen.has(index);
          return (
            <li key={index}>
              <button
                type="button"
                role="checkbox"
                aria-checked={selected}
                onClick={() => toggle(index)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-accent-surface/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent aria-checked:bg-accent-surface"
              >
                <FileIcon name={file.name} />
                <span className="min-w-0 flex-1">
                  <span className="block wrap-anywhere">{file.name}</span>
                  <span className="block text-xs text-muted">{formatBytes(file.size)}</span>
                </span>
                <span className={`grid size-6 shrink-0 place-items-center rounded-full ${selected ? 'bg-accent text-accent-ink' : 'border-2 border-outline'}`}>
                  {selected && <Check size={15} aria-hidden="true" />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {peer.folderName ? (
        <p className="flex flex-wrap items-center gap-x-3 px-4 pt-3 text-xs text-muted">
          <span className="wrap-anywhere">Saving to folder “{peer.folderName}”</span>
          <button type="button" className="transfer-link min-h-11 text-xs" onClick={peer.forgetFolder}>
            Use downloads instead
          </button>
        </p>
      ) : !canPickFolder && (
        <p className="px-4 pt-3 text-xs text-muted">
          Saving straight to a folder isn’t available here. It needs a supporting browser on localhost or HTTPS.
        </p>
      )}
      {error && <p role="alert" className="px-4 pt-2 text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2 p-4">
        <button type="button" className="transfer-button transfer-button-secondary rounded-full" onClick={() => void peer.respondFiles(transfer.id, [])}>
          Decline
        </button>
        {canPickFolder && !peer.folderName && (
          <button type="button" className="transfer-button transfer-button-secondary rounded-full" disabled={chosen.size === 0} onClick={() => void saveToFolder()}>
            <FolderDown size={16} aria-hidden="true" /> Save to folder
          </button>
        )}
        <button
          type="button"
          className="transfer-button transfer-button-primary flex-1 rounded-full"
          disabled={chosen.size === 0}
          onClick={() => void peer.respondFiles(transfer.id, [...chosen])}
        >
          Receive {count(chosen.size)}
        </button>
      </div>
    </article>
  );
}

// Average speed since the files were accepted.
function speed(bytes: number, milliseconds: number) {
  return `${formatBytes(bytes / (Math.max(1, milliseconds) / 1000))}/s`;
}

function Timing({ transfer }: { transfer: Transfer }) {
  const { startedAt, finishedAt, status, bytes } = transfer;
  if (status !== 'complete' || !startedAt || !finishedAt) return null;
  const taken = finishedAt - startedAt;
  return (
    <p className="mt-0.5 text-xs text-muted">
      {formatBytes(bytes)} in {(taken / 1000).toFixed(1)} s · {speed(bytes, taken)}
    </p>
  );
}

function timeLeft(transfer: Transfer, size: number) {
  if (!transfer.startedAt || transfer.bytes <= 0) return '';
  const speed = transfer.bytes / Math.max(1, Date.now() - transfer.startedAt);
  const seconds = Math.ceil((size - transfer.bytes) / speed / 1000);
  if (seconds <= 0) return '';
  return seconds < 60 ? ` · ${seconds} s left` : ` · ${Math.ceil(seconds / 60)} min left`;
}

// The file being moved right now, judged by how many bytes have gone.
export function currentFile(transfer: Transfer) {
  let end = 0;
  return transfer.files.find((file) => (end += file.size) > transfer.bytes) ?? transfer.files.at(-1)!;
}

function Running({ transfer, peer }: { transfer: Transfer; peer: PeerLink }) {
  const size = totalBytes(transfer.files);
  const progress = size ? (transfer.bytes / size) * 100 : 0;
  const file = currentFile(transfer);
  const sending = transfer.direction === 'out';
  const status = transfer.status === 'offered'
    ? 'Waiting for the other device to accept…'
    : transfer.status === 'confirming'
      ? 'Finishing…'
      : `${sending ? 'Sending' : 'Receiving'} ${Math.floor(progress)}%`
        + (transfer.startedAt && transfer.bytes > 0 ? ` · ${speed(transfer.bytes, Date.now() - transfer.startedAt)}` : '')
        + timeLeft(transfer, size);

  return (
    <article className="transfer-panel space-y-2">
      <div className="flex items-center gap-3">
        <FileIcon name={file.name} />
        <div className="min-w-0 flex-1 text-sm">
          <p className="wrap-anywhere">
            {file.name}
            {transfer.files.length > 1 && <span className="text-muted"> · {count(transfer.files.length)}</span>}
          </p>
          <p role="status" className="text-xs text-muted">{status}</p>
        </div>
        {transfer.status !== 'confirming' && (
          <button type="button" aria-label="Cancel transfer" className="transfer-button size-11 shrink-0 rounded-full p-0 hover:bg-accent-surface" onClick={() => peer.cancelFiles(transfer.id)}>
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {transfer.status !== 'offered' && <ProgressBar progress={progress} />}
    </article>
  );
}

function Received({ transfer, peer }: { transfer: Transfer; peer: PeerLink }) {
  const downloadable = transfer.received.filter((file) => file.url);

  function downloadAll() {
    transfer.received.forEach((file, index) => {
      if (!file.url) return;
      const link = document.createElement('a');
      link.href = file.url;
      link.download = file.name;
      link.click();
      peer.markDownloaded(transfer.id, index);
    });
  }

  return (
    <article className="transfer-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={`flex items-center gap-2 font-semibold ${transfer.status === 'complete' ? 'text-success' : ''}`}>
          {transfer.status === 'complete' && <CircleCheck size={18} aria-hidden="true" />}
          {count(transfer.received.length)} received
        </h3>
        {downloadable.length > 1 && (
          <button type="button" className="transfer-button transfer-button-secondary rounded-full" onClick={downloadAll}>
            Download all
          </button>
        )}
      </div>
      <Timing transfer={transfer} />
      {transfer.note && <p role="alert" className="mt-1 text-sm text-danger">{transfer.note}</p>}
      <ul className="mt-1 max-h-72 divide-y divide-outline overflow-y-auto">
        {transfer.received.map((file, index) => (
          <TransferFileRow key={index} file={file} detail={file.downloaded ? 'Downloaded' : file.url ? undefined : 'Saved to folder'}>
            {file.url ? (
              <a
                href={file.url}
                download={file.name}
                aria-label={`Download ${file.name}`}
                onClick={() => peer.markDownloaded(transfer.id, index)}
                className={`grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-accent ${file.downloaded ? 'bg-success/20 text-success' : 'bg-accent-surface text-accent hover:bg-accent hover:text-accent-ink'}`}
              >
                {file.downloaded ? <Check size={18} aria-hidden="true" /> : <Download size={18} aria-hidden="true" />}
              </a>
            ) : (
              <Check size={18} className="shrink-0 text-success" aria-hidden="true" />
            )}
          </TransferFileRow>
        ))}
      </ul>
    </article>
  );
}

function Finished({ transfer }: { transfer: Transfer }) {
  const sent = transfer.status === 'complete';
  return (
    <article className="transfer-panel">
      <h3 className={`flex items-center gap-2 font-semibold ${sent ? 'text-success' : ''}`}>
        {sent && <CircleCheck size={18} aria-hidden="true" />}
        {sent ? `${count(transfer.files.length)} sent` : transfer.direction === 'out' ? 'Not sent' : 'Not received'}
      </h3>
      <Timing transfer={transfer} />
      {transfer.note && <p role="alert" className="mt-1 text-sm text-danger">{transfer.note}</p>}
      <ul className="mt-1 max-h-72 divide-y divide-outline overflow-y-auto">
        {transfer.files.map((file, index) => <TransferFileRow key={index} file={file} />)}
      </ul>
    </article>
  );
}

export default function TransferList({ peer, from }: { peer: PeerLink; from: string }) {
  if (peer.transfers.length === 0) return null;
  const finished = peer.transfers.some(({ status }) => status === 'complete' || status === 'failed');

  return (
    <section className="mx-auto w-full max-w-[460px] space-y-3" aria-label="Transfers">
      {finished && (
        <div className="text-right">
          <button type="button" className="transfer-link min-h-11" onClick={peer.clearFinished}>Clear finished</button>
        </div>
      )}
      {peer.transfers.map((transfer) => {
        const incoming = transfer.direction === 'in';
        if (incoming && transfer.status === 'offered') return <Offer key={transfer.id} transfer={transfer} peer={peer} from={from} />;
        const done = transfer.status === 'complete' || transfer.status === 'failed';
        return (
          <div key={transfer.id} className="space-y-3">
            {!done && <Running transfer={transfer} peer={peer} />}
            {incoming && transfer.received.length > 0 && <Received transfer={transfer} peer={peer} />}
            {done && !(incoming && transfer.received.length > 0) && <Finished transfer={transfer} />}
            {incoming && transfer.status === 'failed' && transfer.received.length > 0 && <Finished transfer={{ ...transfer, files: transfer.files.slice(transfer.received.length) }} />}
          </div>
        );
      })}
    </section>
  );
}
