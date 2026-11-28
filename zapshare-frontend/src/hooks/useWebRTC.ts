'use client';

// Direct WebRTC connections that stay open between two devices.
// There are several side by side ("lanes"), because one connection alone may not use
// all of the network. The first lane decides whether the devices count as connected.
// The others only add speed: if one cannot be set up, transfers use the rest.
import { useCallback, useEffect, useRef } from 'react';
import type { SignalMessage } from '@/lib/transfer';

const controlLabel = 'zapshare-control';
const filePrefix = 'files:';
const defaultLanes = 4;
const maxLanes = 8;
const megabyte = 1024 * 1024;

// Adding ?lanes=1 to the address overrides the rules below, to compare speeds.
function forcedLanes() {
  const wanted = Number(new URLSearchParams(window.location.search).get('lanes'));
  return Number.isInteger(wanted) && wanted >= 1 && wanted <= maxLanes ? wanted : undefined;
}

// How many lanes a batch of files uses, by its total size.
function lanesForSize(bytes: number) {
  if (bytes < 10 * megabyte) return 1;
  if (bytes < 20 * megabyte) return 4;
  if (bytes < 50 * megabyte) return 3;
  return 4;
}

type Callbacks = {
  sendSignal: (message: SignalMessage) => void;
  onConnected: () => void;
  onFileChannel: (transferId: string, channel: RTCDataChannel) => void;
  onFailed: (message: string) => void;
};

type Lane = {
  connection: RTCPeerConnection;
  candidates: RTCIceCandidateInit[];
  ready: boolean;
};

type Peer = {
  id: string;
  initiator: boolean;
  lanes: Map<number, Lane>;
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
    peer.lanes.forEach((lane) => lane.connection.close());
  }, []);

  useEffect(() => close, [close]);

  function fail(peer: Peer, message: string) {
    if (activePeer.current === peer) callbacks.current.onFailed(message);
  }

  // Losing the first lane ends the link. Losing another just means one lane fewer.
  function laneFailed(peer: Peer, number: number, message: string) {
    if (number === 0) fail(peer, message);
    else {
      const lane = peer.lanes.get(number);
      if (lane) lane.ready = false;
    }
  }

  // The control channel only tells us the lane is open or has dropped.
  function watchControl(peer: Peer, number: number, lane: Lane, channel: RTCDataChannel) {
    const opened = () => {
      if (activePeer.current !== peer) return;
      lane.ready = true;
      if (number !== 0) return;
      clearTimeout(peer.timeout);
      callbacks.current.onConnected();
    };
    channel.addEventListener('close', () => laneFailed(peer, number, 'The connection to the other device closed.'));
    if (channel.readyState === 'open') opened();
    else channel.addEventListener('open', opened, { once: true });
  }

  function createLane(peer: Peer, number: number): Lane {
    const connection = new RTCPeerConnection({ iceServers: [] });
    const lane: Lane = { connection, candidates: [], ready: false };
    peer.lanes.set(number, lane);

    connection.onicecandidate = ({ candidate }) => {
      if (!candidate || activePeer.current !== peer) return;
      try {
        // The server forwards `data` untouched, so the lane number travels inside it.
        callbacks.current.sendSignal({ id: peer.id, type: 'candidate', data: { ...candidate.toJSON(), lane: number } });
      } catch {
        fail(peer, 'The local server is offline.');
      }
    };
    connection.oniceconnectionstatechange = () => {
      if (connection.iceConnectionState === 'failed') {
        laneFailed(peer, number, 'The connection to the other device failed.');
      }
    };
    connection.ondatachannel = ({ channel }) => {
      if (channel.label === controlLabel && !peer.initiator) {
        watchControl(peer, number, lane, channel);
      } else if (channel.label.startsWith(filePrefix)) {
        channel.binaryType = 'arraybuffer';
        callbacks.current.onFileChannel(channel.label.slice(filePrefix.length), channel);
      } else {
        channel.close();
      }
    };
    return lane;
  }

  async function sendOffer(peer: Peer, number: number) {
    try {
      const lane = createLane(peer, number);
      watchControl(peer, number, lane, lane.connection.createDataChannel(controlLabel));
      await lane.connection.setLocalDescription(await lane.connection.createOffer());
      const description = lane.connection.localDescription;
      if (activePeer.current === peer && description) {
        callbacks.current.sendSignal({ id: peer.id, type: 'offer', data: { type: description.type, sdp: description.sdp, lane: number } });
      }
    } catch {
      laneFailed(peer, number, 'Could not start the connection.');
    }
  }

  // Both devices call this once the connection is accepted. The initiator makes the offers.
  async function open(id: string, initiator: boolean) {
    close();
    const peer: Peer = {
      id,
      initiator,
      lanes: new Map(),
      timeout: setTimeout(() => fail(peer, 'The devices could not establish a local connection.'), 25_000),
    };
    activePeer.current = peer;
    if (!initiator) return;
    // Sizes are unknown at this point, so open as many as any batch might use.
    await Promise.all(Array.from({ length: forcedLanes() ?? defaultLanes }, (_, number) => sendOffer(peer, number)));
  }

  async function handleSignal(message: SignalMessage) {
    const peer = activePeer.current;
    if (!peer || peer.id !== message.id) return;
    const number = message.data.lane ?? 0;
    if (!Number.isInteger(number) || number < 0 || number >= maxLanes) return;
    // The answering side learns about each lane from the messages for it.
    const lane = peer.lanes.get(number) ?? (peer.initiator ? undefined : createLane(peer, number));
    if (!lane) return;
    const { connection, candidates } = lane;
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
        const description = connection.localDescription;
        if (activePeer.current === peer && description) {
          callbacks.current.sendSignal({ id: message.id, type: 'answer', data: { type: description.type, sdp: description.sdp, lane: number } });
        }
      }
    } catch {
      laneFailed(peer, number, 'Could not set up the connection.');
    }
  }

  // One new channel for this transfer on as many open lanes as its size calls for.
  function createFileChannels(transferId: string, bytes: number) {
    const peer = activePeer.current;
    const open = [...(peer?.lanes.values() ?? [])]
      .filter((lane) => lane.ready)
      .slice(0, forcedLanes() ?? lanesForSize(bytes));
    if (open.length === 0) throw new Error('You are not connected.');
    return open.map(({ connection }) => {
      const channel = connection.createDataChannel(`${filePrefix}${transferId}`, { ordered: true });
      channel.binaryType = 'arraybuffer';
      return channel;
    });
  }

  return { open, handleSignal, createFileChannels, close };
}
