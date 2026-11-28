'use client';

// The live connection to the backend. It carries control messages only, never file bytes.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { getBackendUrl } from '@/lib/backend-url';
import type { EndReason, FileInfo, Receiver, SignalMessage } from '@/lib/transfer';

export type Role = 'sender' | 'receiver';
type Reply = { ok: true; code?: string } | { ok: false; error: string };
type Acknowledge = (reply: Reply) => void;
type Ended = { id: string; reason: EndReason; historySaved?: boolean };

type ServerEvents = {
  receivers: (receivers: Receiver[]) => void;
  'incoming-connection': (request: { id: string; name: string }) => void;
  'connection-accepted': (connection: { id: string }) => void;
  'connection-ended': (connection: Ended) => void;
  'connection-signal': (message: SignalMessage) => void;
  'incoming-files': (offer: { id: string; sender: string; files: FileInfo[] }) => void;
  'files-response': (response: { id: string; accepted: number[] }) => void;
  'files-ended': (transfer: Ended) => void;
};

type ClientEvents = {
  register: (registration: { role: Role }, acknowledge: Acknowledge) => void;
  'request-connection': (request: { code: string }, acknowledge: Acknowledge) => void;
  'respond-connection': (response: { id: string; accept: boolean }, acknowledge: Acknowledge) => void;
  'connection-signal': (message: SignalMessage) => void;
  'disconnect-peer': () => void;
  'offer-files': (offer: { id: string; files: FileInfo[] }, acknowledge: Acknowledge) => void;
  'respond-files': (response: { id: string; accepted: number[] }, acknowledge: Acknowledge) => void;
  'cancel-files': (transfer: { id: string }) => void;
  'files-received': (transfer: { id: string }) => void;
};

type Handlers = {
  onConnectionRequest: ServerEvents['incoming-connection'];
  onConnectionAccepted: ServerEvents['connection-accepted'];
  onConnectionEnded: ServerEvents['connection-ended'];
  onConnectionSignal: ServerEvents['connection-signal'];
  onIncomingFiles: ServerEvents['incoming-files'];
  onFilesResponse: ServerEvents['files-response'];
  onFilesEnded: ServerEvents['files-ended'];
  onOffline: () => void;
};

type SignalingSocket = Socket<ServerEvents, ClientEvents>;

function checkReply(reply: Reply) {
  if (!reply.ok) throw new Error(reply.error);
  return reply;
}

export function useWebSocket(role: Role, handlers: Handlers) {
  const router = useRouter();
  const socketRef = useRef<SignalingSocket | null>(null);
  const callbacks = useRef(handlers);
  const [status, setStatus] = useState<'connecting' | 'ready' | 'offline'>('connecting');
  const [code, setCode] = useState<string>();
  const [receivers, setReceivers] = useState<Receiver[]>([]);

  useEffect(() => {
    callbacks.current = handlers;
  });

  useEffect(() => {
    const socket: SignalingSocket = io(getBackendUrl(), {
      autoConnect: false,
      transports: ['websocket'],
      withCredentials: true,
    });
    socketRef.current = socket;

    socket.on('connect', async () => {
      const connectionId = socket.id;
      try {
        const reply = checkReply(await socket.timeout(5000).emitWithAck('register', { role }));
        if (!socket.connected || socket.id !== connectionId || socketRef.current !== socket) return;
        setCode(reply.code);
        setStatus('ready');
      } catch {
        if (socket.connected && socket.id === connectionId) setStatus('offline');
      }
    });
    socket.on('connect_error', (error) => {
      setStatus('offline');
      if (error.message === 'Sign in to ZapShare.') router.replace('/sign-in');
    });
    socket.on('disconnect', (reason) => {
      setStatus('offline');
      setCode(undefined);
      setReceivers([]);
      callbacks.current.onOffline();
      if (reason === 'io server disconnect') router.replace('/sign-in');
    });
    socket.on('receivers', setReceivers);
    socket.on('incoming-connection', (event) => callbacks.current.onConnectionRequest(event));
    socket.on('connection-accepted', (event) => callbacks.current.onConnectionAccepted(event));
    socket.on('connection-ended', (event) => callbacks.current.onConnectionEnded(event));
    socket.on('connection-signal', (event) => callbacks.current.onConnectionSignal(event));
    socket.on('incoming-files', (event) => callbacks.current.onIncomingFiles(event));
    socket.on('files-response', (event) => callbacks.current.onFilesResponse(event));
    socket.on('files-ended', (event) => callbacks.current.onFilesEnded(event));
    socket.connect();

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [role, router]);

  function connectedSocket() {
    const socket = socketRef.current;
    if (!socket?.connected) throw new Error('The local server is offline.');
    return socket;
  }

  return {
    status,
    code,
    receivers,
    async requestConnection(code: string) {
      checkReply(await connectedSocket().timeout(5000).emitWithAck('request-connection', { code }));
    },
    async respondConnection(id: string, accept: boolean) {
      checkReply(await connectedSocket().timeout(5000).emitWithAck('respond-connection', { id, accept }));
    },
    sendSignal(message: SignalMessage) {
      connectedSocket().emit('connection-signal', message);
    },
    disconnectPeer() {
      socketRef.current?.emit('disconnect-peer');
    },
    async offerFiles(id: string, files: FileInfo[]) {
      checkReply(await connectedSocket().timeout(5000).emitWithAck('offer-files', { id, files }));
    },
    async respondFiles(id: string, accepted: number[]) {
      checkReply(await connectedSocket().timeout(5000).emitWithAck('respond-files', { id, accepted }));
    },
    cancelFiles(id: string) {
      socketRef.current?.emit('cancel-files', { id });
    },
    filesReceived(id: string) {
      connectedSocket().emit('files-received', { id });
    },
  };
}
