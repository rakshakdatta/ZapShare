'use client';

// One direct WebRTC connection that stays open between two devices.
// Each batch of files travels on its own data channel, so both directions can run together.
import { useCallback, useEffect, useRef } from 'react';
import type { SignalMessage } from '@/lib/transfer';

const controlLabel = 'zapshare-control';
const filePrefix = 'files:';

type Callbacks = {
  sendSignal: (message: SignalMessage) => void;
  onConnected: () => void;
  onFileChannel: (transferId: string, channel: RTCDataChannel) => void;
  onFailed: (message: string) => void;
};

type Peer = {
  id: string;
  connection: RTCPeerConnection;
  candidates: RTCIceCandidateInit[];
  timeout: ReturnType<typeof setTimeout>;
};

export function useWebRTC(handlers: Callbacks) {
  const activePeer = useRef<Peer | null>(null);
  const callbacks = useRef(handlers);

  useEffect(() => {
    callbacks.current = handlers;
  });

  const close = useCallback(() => {
    const peer = activePeer.current;
    if (!peer) return;
    activePeer.current = null;
    clearTimeout(peer.timeout);
    peer.connection.close();
  }, []);

  useEffect(() => close, [close]);

  function fail(peer: Peer, message: string) {
    if (activePeer.current === peer) callbacks.current.onFailed(message);
  }

  // The control channel only tells us the connection is open or has dropped.
  function watchControl(peer: Peer, channel: RTCDataChannel) {
    const opened = () => {
      if (activePeer.current !== peer) return;
      clearTimeout(peer.timeout);
      callbacks.current.onConnected();
    };
    channel.addEventListener('close', () => fail(peer, 'The connection to the other device closed.'));
    if (channel.readyState === 'open') opened();
    else channel.addEventListener('open', opened, { once: true });
  }

  // Both devices call this once the connection is accepted. The initiator makes the offer.
  async function open(id: string, initiator: boolean) {
    close();
    const connection = new RTCPeerConnection({ iceServers: [] });
    const peer: Peer = {
      id,
      connection,
      candidates: [],
      timeout: setTimeout(() => fail(peer, 'The devices could not establish a local connection.'), 25_000),
    };
    activePeer.current = peer;

    connection.onicecandidate = ({ candidate }) => {
      if (!candidate || activePeer.current !== peer) return;
      try {
        callbacks.current.sendSignal({ id, type: 'candidate', data: candidate.toJSON() });
      } catch {
        fail(peer, 'The local server is offline.');
      }
    };
    connection.oniceconnectionstatechange = () => {
      if (connection.iceConnectionState === 'failed') fail(peer, 'The connection to the other device failed.');
    };
    connection.ondatachannel = ({ channel }) => {
      if (channel.label === controlLabel && !initiator) {
        watchControl(peer, channel);
      } else if (channel.label.startsWith(filePrefix)) {
        channel.binaryType = 'arraybuffer';
        callbacks.current.onFileChannel(channel.label.slice(filePrefix.length), channel);
      } else {
        channel.close();
      }
    };

    if (!initiator) return;
    try {
      watchControl(peer, connection.createDataChannel(controlLabel));
      await connection.setLocalDescription(await connection.createOffer());
      if (activePeer.current === peer && connection.localDescription) {
        callbacks.current.sendSignal({ id, type: 'offer', data: connection.localDescription.toJSON() });
      }
    } catch {
      fail(peer, 'Could not start the connection.');
    }
  }

  async function handleSignal(message: SignalMessage) {
    const peer = activePeer.current;
    if (!peer || peer.id !== message.id) return;
    const { connection, candidates } = peer;
    try {
      if (message.type === 'candidate') {
        if (connection.remoteDescription) await connection.addIceCandidate(message.data);
        else candidates.push(message.data);
        return;
      }

      await connection.setRemoteDescription(message.data);
      for (const candidate of candidates.splice(0)) {
        if (activePeer.current !== peer) return;
        await connection.addIceCandidate(candidate);
      }
      if (message.type === 'offer' && activePeer.current === peer) {
        await connection.setLocalDescription(await connection.createAnswer());
        if (activePeer.current === peer && connection.localDescription) {
          callbacks.current.sendSignal({ id: message.id, type: 'answer', data: connection.localDescription.toJSON() });
        }
      }
    } catch {
      fail(peer, 'Could not set up the connection.');
    }
  }

  function createFileChannel(transferId: string) {
    const peer = activePeer.current;
    if (!peer) throw new Error('You are not connected.');
    const channel = peer.connection.createDataChannel(`${filePrefix}${transferId}`, { ordered: true });
    channel.binaryType = 'arraybuffer';
    return channel;
  }

  return { open, handleSignal, createFileChannel, close };
}
