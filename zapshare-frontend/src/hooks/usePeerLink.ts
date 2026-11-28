'use client';

// Ties the two layers together: useWebSocket asks and answers, useWebRTC moves the bytes.
import { useEffect, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import { useWebRTC } from '@/hooks/useWebRTC';
import { useWebSocket } from '@/hooks/useWebSocket';
import { createReceiver, sendFiles } from '@/lib/file-transfer';
import { endMessages, historySaveError, totalBytes } from '@/lib/transfer';
import type { FileInfo } from '@/lib/transfer';

export type Link =
  | { state: 'idle' }
  | { state: 'requesting'; name: string }
  | { state: 'incoming'; id: string; name: string }
  | { state: 'connecting' | 'connected'; id: string; name: string };

export type ReceivedFile = { name: string; size: number; url?: string; downloaded?: boolean };

export type Transfer = {
  id: string;
  direction: 'out' | 'in';
  status: 'offered' | 'active' | 'confirming' | 'complete' | 'failed';
  // Everything offered, then only the chosen files once accepted.
  files: FileInfo[];
  bytes: number;
  received: ReceivedFile[];
  // When the bytes started moving, for the time-left estimate.
  startedAt?: number;
  finishedAt?: number;
  note?: string;
};

// What a running transfer needs that the screen does not.
type Job = {
  direction: 'out' | 'in';
  files: FileInfo[];
  source?: File[];
  directory?: FileSystemDirectoryHandle;
  // One per lane of the connection.
  channels?: RTCDataChannel[];
  receiver?: ReturnType<typeof createReceiver>;
  accepted?: boolean;
  // Set on the receiving side once every file has arrived.
  done?: boolean;
};

function bytesBefore(files: FileInfo[], index: number) {
  return totalBytes(files.slice(0, index));
}

export function usePeerLink(name: string, onSessionEnded: () => void) {
  const [link, setLinkState] = useState<Link>({ state: 'idle' });
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [notice, setNotice] = useState('');
  const linkRef = useRef<Link>(link);
  // Chosen once, then used for later files until the connection ends.
  const folderRef = useRef<FileSystemDirectoryHandle>(undefined);
  const [folderName, setFolderName] = useState('');
  const jobs = useRef(new Map<string, Job>());
  const downloadUrls = useRef(new Set<string>());

  useEffect(() => {
    const urls = downloadUrls.current;
    const running = jobs.current;
    return () => {
      running.forEach((job) => job.receiver?.stop());
      running.clear();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  function setFolder(folder?: FileSystemDirectoryHandle) {
    folderRef.current = folder;
    setFolderName(folder?.name ?? '');
  }

  function setLink(next: Link) {
    linkRef.current = next;
    setLinkState(next);
  }

  function update(id: string, change: (transfer: Transfer) => Partial<Transfer>) {
    setTransfers((previous) => previous.map((transfer) =>
      transfer.id === id ? { ...transfer, ...change(transfer) } : transfer,
    ));
  }

  // Marks a transfer finished. After success the sender closes the channels itself,
  // because its last acknowledgments may still be on the way.
  function settle(id: string, succeeded: boolean, note?: string) {
    const job = jobs.current.get(id);
    if (!job) return;
    jobs.current.delete(id);
    if (!succeeded) {
      job.receiver?.stop();
      job.channels?.forEach((channel) => channel.close());
    }
    update(id, (transfer) => ({
      status: succeeded ? 'complete' : 'failed',
      finishedAt: Date.now(),
      bytes: succeeded ? totalBytes(transfer.files) : transfer.bytes,
      note,
    }));
  }

  function failTransfer(id: string, error: unknown) {
    if (!jobs.current.has(id)) return;
    socket.cancelFiles(id);
    settle(id, false, error instanceof Error ? error.message : 'The transfer failed.');
  }

  function endLink(message: string) {
    for (const [id, job] of jobs.current) {
      if (job.done) settle(id, true);
      else settle(id, false, endMessages.disconnected);
    }
    rtc.close();
    setFolder(undefined);
    setLink({ state: 'idle' });
    setNotice(message);
  }

  const rtc = useWebRTC({
    sendSignal: (message) => socket.sendSignal(message),
    onConnected() {
      const current = linkRef.current;
      if (current.state === 'connecting') setLink({ ...current, state: 'connected' });
    },
    onFailed(message) {
      socket.disconnectPeer();
      endLink(message);
    },
    onFileChannel(id, channel) {
      const job = jobs.current.get(id);
      if (!job || job.direction !== 'in' || !job.accepted) {
        channel.close();
        return;
      }
      (job.channels ??= []).push(channel);
      job.receiver ??= createReceiver(job.files, {
        directory: job.directory,
        onProgress(index, bytes) {
          update(id, () => ({ bytes: bytesBefore(job.files, index) + bytes }));
        },
        onFile(index, blob) {
          const url = blob ? URL.createObjectURL(blob) : undefined;
          if (url) downloadUrls.current.add(url);
          const { name, size } = job.files[index];
          update(id, (transfer) => ({ received: [...transfer.received, { name, size, url }] }));
        },
        onDone() {
          job.done = true;
          update(id, () => ({ status: 'confirming' }));
          try {
            socket.filesReceived(id);
          } catch {
            settle(id, true);
          }
        },
        onError: (error) => failTransfer(id, error),
      });
      job.receiver.attach(channel);
    },
  });

  async function sendOn(id: string, job: Job, files: File[]) {
    try {
      const channels = rtc.createFileChannels(id, totalBytes(files));
      job.channels = channels;
      await Promise.all(channels.map((channel) => new Promise<void>((resolve, reject) => {
        channel.addEventListener('open', () => resolve(), { once: true });
        channel.addEventListener('close', () => reject(new Error('The file connection closed.')), { once: true });
      })));
      await sendFiles(channels, files, (index, bytes) => {
        if (jobs.current.has(id)) update(id, () => ({ bytes: bytesBefore(files, index) + bytes }));
      });
      if (jobs.current.has(id)) update(id, () => ({ status: 'confirming' }));
      channels.forEach((channel) => channel.close());
    } catch (error) {
      // If the other device cancelled, its closed channel can beat the server's notice here.
      // Give that notice a moment so the screen shows the real reason.
      setTimeout(() => failTransfer(id, error), 2000);
    }
  }

  const socket = useWebSocket(name, {
    onSessionEnded,
    onConnectionRequest({ id, name }) {
      setNotice('');
      setLink({ state: 'incoming', id, name });
    },
    onConnectionAccepted({ id }) {
      const current = linkRef.current;
      if (current.state !== 'requesting' && current.state !== 'incoming') return;
      setLink({ state: 'connecting', id, name: current.name });
      void rtc.open(id, current.state === 'requesting');
    },
    onConnectionEnded({ reason }) {
      if (linkRef.current.state === 'idle') return;
      const messages: Record<string, string> = {
        declined: 'The other device declined the connection.',
        expired: 'The connection request expired.',
      };
      endLink(messages[reason] ?? 'Disconnected.');
    },
    onConnectionSignal: (message) => void rtc.handleSignal(message),
    onIncomingFiles({ id, files }) {
      jobs.current.set(id, { direction: 'in', files });
      setTransfers((previous) => [
        { id, direction: 'in', status: 'offered', files, bytes: 0, received: [] },
        ...previous,
      ]);
    },
    onFilesResponse({ id, accepted }) {
      const job = jobs.current.get(id);
      if (!job?.source || job.direction !== 'out' || job.accepted) return;
      const files = accepted.map((index) => job.source![index]);
      job.accepted = true;
      job.files = files;
      update(id, () => ({
        status: 'active',
        startedAt: Date.now(),
        files: files.map(({ name, size }) => ({ name, size })),
      }));
      void sendOn(id, job, files);
    },
    onFilesEnded({ id, reason, historySaved }) {
      const job = jobs.current.get(id);
      if (!job) return;
      if (reason === 'completed' || job.done) {
        settle(id, true, historySaved === false ? historySaveError : undefined);
      } else {
        settle(id, false, endMessages[reason]);
      }
    },
    onOffline() {
      if (linkRef.current.state !== 'idle') endLink('The local server disconnected.');
    },
  });

  return {
    status: socket.status,
    code: socket.code,
    // Everyone else online. This device is left out.
    devices: socket.devices.filter((device) => device.code !== socket.code),
    link,
    transfers,
    notice,
    folderName,
    forgetFolder: () => setFolder(undefined),

    async connect(code: string, name: string) {
      if (linkRef.current.state !== 'idle') return;
      setNotice('');
      setLink({ state: 'requesting', name });
      try {
        await socket.requestConnection(code);
      } catch (error) {
        endLink(error instanceof Error ? error.message : 'Could not connect.');
      }
    },
    async respondConnection(accept: boolean) {
      const current = linkRef.current;
      if (current.state !== 'incoming') return;
      if (!accept) setLink({ state: 'idle' });
      try {
        await socket.respondConnection(current.id, accept);
      } catch (error) {
        endLink(error instanceof Error ? error.message : 'Could not answer the request.');
      }
    },
    disconnect() {
      socket.disconnectPeer();
      endLink('Disconnected.');
    },
    async offerFiles(files: File[]) {
      const id = uuid();
      const info = files.map(({ name, size }) => ({ name, size }));
      jobs.current.set(id, { direction: 'out', files: info, source: files });
      setTransfers((previous) => [
        { id, direction: 'out', status: 'offered', files: info, bytes: 0, received: [] },
        ...previous,
      ]);
      try {
        await socket.offerFiles(id, info);
      } catch (error) {
        failTransfer(id, error);
      }
    },
    // `accepted` holds the positions of the chosen files. An empty list declines.
    async respondFiles(id: string, accepted: number[], directory?: FileSystemDirectoryHandle) {
      const job = jobs.current.get(id);
      if (!job || job.direction !== 'in' || job.accepted) return;
      const indexes = [...accepted].sort((a, b) => a - b);
      if (indexes.length > 0) {
        if (directory) setFolder(directory);
        job.accepted = true;
        job.directory = folderRef.current;
        job.files = indexes.map((index) => job.files[index]);
        update(id, () => ({ status: 'active', startedAt: Date.now(), files: job.files }));
      }
      try {
        await socket.respondFiles(id, indexes);
      } catch (error) {
        failTransfer(id, error);
      }
    },
    markDownloaded(id: string, index: number) {
      update(id, (transfer) => ({
        received: transfer.received.map((file, position) =>
          position === index ? { ...file, downloaded: true } : file,
        ),
      }));
    },
    cancelFiles(id: string) {
      failTransfer(id, new Error(endMessages.cancelled));
    },
    clearFinished() {
      downloadUrls.current.forEach((url) => URL.revokeObjectURL(url));
      downloadUrls.current.clear();
      setTransfers((previous) => previous.filter(({ id }) => jobs.current.has(id)));
    },
  };
}

export type PeerLink = ReturnType<typeof usePeerLink>;
