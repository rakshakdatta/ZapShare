'use client';

// The live connection to the backend. It carries control messages only, never file bytes.
import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { getBackendUrl } from '@/lib/backend-url';
import type { Device, EndReason, FileInfo, SignalMessage } from '@/lib/transfer';

type Reply = { ok: true; code?: string } | { ok: false; error: string };
type Acknowledge = (reply: Reply) => void;
type Ended = { id: string; reason: EndReason; historySaved?: boolean };

type ServerEvents = {
  devices: (devices: Device[]) => void;
  'incoming-connection': (request: { id: string; name: string }) => void;
  'connection-accepted': (connection: { id: string }) => void;
  'connection-ended': (connection: Ended) => void;
  'connection-signal': (message: SignalMessage) => void;
  'incoming-files': (offer: { id: string; sender: string; files: FileInfo[] }) => void;
  'files-response': (response: { id: string; accepted: number[] }) => void;
  'files-ended': (transfer: Ended) => void;
};

type ClientEvents = {
  register: (registration: { name: string }, acknowledge: Acknowledge) => void;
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
  // The server ended this socket because the account session ended.
  onSessionEnded: () => void;
};

type SignalingSocket = Socket<ServerEvents, ClientEvents>;

function checkReply(reply: Reply) {
  if (!reply.ok) throw new Error(reply.error);
  return reply;
}

// `name` is empty until the page knows what to call this device.
export function useWebSocket(name: string, handlers: Handlers) {
  const nameRef = useRef(name);
  const ready = name !== '';
  const socketRef = useRef<SignalingSocket | null>(null);
  const callbacks = useRef(handlers);
  const [status, setStatus] = useState<'connecting' | 'ready' | 'offline'>('connecting');
  const [code, setCode] = useState<string>();
  const [devices, setDevices] = useState<Device[]>([]);

  useEffect(() => {
    callbacks.current = handlers;
  });

  // Registering again renames the device without dropping its connection.
  useEffect(() => {
    nameRef.current = name;
    const socket = socketRef.current;
    if (name && socket?.connected) socket.emit('register', { name }, () => {});
  }, [name]);

  useEffect(() => {
    if (!ready) return;
    const socket: SignalingSocket = io(getBackendUrl(), {
      autoConnect: false,
      transports: ['websocket'],
      withCredentials: true,
    });
    socketRef.current = socket;

    socket.on('connect', async () => {
      const connectionId = socket.id;
      try {
        const reply = checkReply(await socket.timeout(5000).emitWithAck('register', { name: nameRef.current }));
        if (!socket.connected || socket.id !== connectionId || socketRef.current !== socket) return;
        setCode(reply.code);
        setStatus('ready');
      } catch {
        if (socket.connected && socket.id === connectionId) setStatus('offline');
      }
    });
    socket.on('connect_error', () => setStatus('offline'));
    socket.on('disconnect', (reason) => {
      setStatus('offline');
      setCode(undefined);
      setDevices([]);
      callbacks.current.onOffline();
      // Signed out or expired: come back as a guest.
      if (reason === 'io server disconnect') {
        callbacks.current.onSessionEnded();
        socket.connect();
      }
    });
    socket.on('devices', setDevices);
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
  }, [ready]);

  function connectedSocket() {
    const socket = socketRef.current;
    if (!socket?.connected) throw new Error('The local server is offline.');
    return socket;
  }

  return {
    status,
    code,
    devices,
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
