// Long-lived connections between two devices, and the file offers made over them.
// The file bytes never pass through here: the browsers send them over WebRTC.
import { randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { DeviceService } from '../../device/device.service';
import { FileInfo, hasFiles, Peer, Reply } from './signaling.types';

type Acknowledge = (reply: Reply) => void;
type EndReason =
  | 'completed'
  | 'declined'
  | 'cancelled'
  | 'disconnected'
  | 'expired';

type Transfer = {
  id: string;
  from: string;
  to: string;
  files: FileInfo[];
  // The files the other device chose. Unset until it answers.
  selected?: FileInfo[];
  sender: Peer;
  receiver: Peer;
  completing?: boolean;
  timeout?: ReturnType<typeof setTimeout>;
};

type Link = {
  id: string;
  initiator: string;
  host: string;
  accepted: boolean;
  transfers: Map<string, Transfer>;
  timeout?: ReturnType<typeof setTimeout>;
};

const requestTimeout = 90_000;

function failed(error: string): Reply {
  return { ok: false, error };
}

export class PeerLinks {
  // Both sockets of a connection point to the same Link.
  private readonly links = new Map<string, Link>();

  constructor(
    private readonly server: Server,
    private readonly peers: Map<string, Peer>,
    private readonly socketsByCode: Map<string, string>,
    private readonly onChange: () => void,
    private readonly devices?: DeviceService,
  ) {}

  has(socketId: string): boolean {
    return this.links.has(socketId);
  }

  attach(client: Socket) {
    const reply = (acknowledge: unknown, result: Reply) => {
      if (typeof acknowledge === 'function')
        (acknowledge as Acknowledge)(result);
    };
    client.on('request-connection', (data: { code: string }, ack?: unknown) =>
      reply(ack, this.requestConnection(client, data)),
    );
    client.on(
      'respond-connection',
      (data: { id: string; accept: boolean }, ack?: unknown) =>
        reply(ack, this.respondConnection(client, data)),
    );
    client.on('connection-signal', (data: Parameters<PeerLinks['signal']>[1]) =>
      this.signal(client, data),
    );
    client.on('disconnect-peer', () => this.disconnect(client));
    client.on(
      'offer-files',
      (data: { id: string; files: FileInfo[] }, ack?: unknown) =>
        reply(ack, this.offerFiles(client, data)),
    );
    client.on(
      'respond-files',
      (data: { id: string; accepted: number[] }, ack?: unknown) =>
        reply(ack, this.respondFiles(client, data)),
    );
    client.on('cancel-files', (data: { id: string }) =>
      this.cancelFiles(client, data),
    );
    client.on('files-received', (data: { id: string }) => {
      void this.filesReceived(client, data);
    });
  }

  requestConnection(client: Socket, data: { code: string }): Reply {
    const requester = this.peers.get(client.id);
    if (!requester || typeof data?.code !== 'string') {
      return failed('Invalid connection request.');
    }
    const host = this.socketsByCode.get(data.code);
    if (!host) return failed('That device is offline or the code has changed.');
    if (host === client.id) return failed('That is your own code.');
    if (this.has(client.id) || this.has(host)) {
      return failed('One of the devices is busy.');
    }

    const link: Link = {
      id: randomUUID(),
      initiator: client.id,
      host,
      accepted: false,
      transfers: new Map(),
    };
    link.timeout = setTimeout(
      () => this.endLink(link, 'expired'),
      requestTimeout,
    );
    this.links.set(client.id, link);
    this.links.set(host, link);
    this.server
      .to(host)
      .emit('incoming-connection', { id: link.id, name: requester.name });
    this.onChange();
    return { ok: true };
  }

  respondConnection(
    client: Socket,
    data: { id: string; accept: boolean },
  ): Reply {
    const link = this.links.get(client.id);
    if (
      !link ||
      link.id !== data?.id ||
      link.host !== client.id ||
      link.accepted ||
      typeof data.accept !== 'boolean'
    ) {
      return failed('This connection request is no longer available.');
    }
    if (!data.accept) {
      this.endLink(link, 'declined');
      return { ok: true };
    }
    clearTimeout(link.timeout);
    link.accepted = true;
    this.server
      .to([link.initiator, link.host])
      .emit('connection-accepted', { id: link.id });
    return { ok: true };
  }

  // Passes WebRTC setup messages to the other device without reading them.
  signal(client: Socket, data: { id: string; type: string; data: unknown }) {
    const link = this.links.get(client.id);
    if (!link?.accepted || link.id !== data?.id) return;

    const isInitiator = link.initiator === client.id;
    if (
      data.type !== 'candidate' &&
      data.type !== (isInitiator ? 'offer' : 'answer')
    ) {
      return;
    }
    this.server.to(this.other(link, client.id)).emit('connection-signal', {
      id: link.id,
      type: data.type,
      data: data.data,
    });
  }

  // Either device may offer files. Each can have one outgoing offer at a time,
  // so both directions can transfer together.
  offerFiles(client: Socket, data: { id: string; files: FileInfo[] }): Reply {
    const link = this.links.get(client.id);
    if (!link?.accepted) return failed('Connect to a device first.');
    if (
      typeof data?.id !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(data.id) ||
      !hasFiles(data.files) ||
      link.transfers.has(data.id)
    ) {
      return failed('Invalid file offer.');
    }
    if ([...link.transfers.values()].some(({ from }) => from === client.id)) {
      return failed('Wait for your current files to finish.');
    }

    const to = this.other(link, client.id);
    const transfer: Transfer = {
      id: data.id,
      from: client.id,
      to,
      files: data.files.map(({ name, size }) => ({ name, size })),
      sender: { ...this.peers.get(client.id)! },
      receiver: { ...this.peers.get(to)! },
    };
    transfer.timeout = setTimeout(
      () => this.endTransfer(link, transfer, 'expired'),
      requestTimeout,
    );
    link.transfers.set(transfer.id, transfer);
    this.server.to(to).emit('incoming-files', {
      id: transfer.id,
      sender: transfer.sender.name,
      files: transfer.files,
    });
    return { ok: true };
  }

  // `accepted` lists the positions of the chosen files. An empty list declines.
  respondFiles(
    client: Socket,
    data: { id: string; accepted: number[] },
  ): Reply {
    const link = this.links.get(client.id);
    const transfer = link?.transfers.get(data?.id);
    if (!link || !transfer || transfer.to !== client.id || transfer.selected) {
      return failed('These files are no longer available.');
    }
    const accepted: unknown = data.accepted;
    if (
      !Array.isArray(accepted) ||
      new Set(accepted).size !== accepted.length ||
      !accepted.every(
        (index) =>
          Number.isInteger(index) &&
          index >= 0 &&
          index < transfer.files.length,
      )
    ) {
      return failed('Invalid file selection.');
    }
    if (accepted.length === 0) {
      this.endTransfer(link, transfer, 'declined');
      return { ok: true };
    }

    // Keep the original order so both browsers agree on what comes next.
    const indexes = (accepted as number[]).slice().sort((a, b) => a - b);
    clearTimeout(transfer.timeout);
    transfer.selected = indexes.map((index) => transfer.files[index]);
    this.server
      .to(transfer.from)
      .emit('files-response', { id: transfer.id, accepted: indexes });
    return { ok: true };
  }

  cancelFiles(client: Socket, data: { id: string }) {
    const link = this.links.get(client.id);
    const transfer = link?.transfers.get(data?.id);
    if (link && transfer && !transfer.completing) {
      this.endTransfer(link, transfer, 'cancelled');
    }
  }

  async filesReceived(client: Socket, data: { id: string }) {
    const link = this.links.get(client.id);
    const transfer = link?.transfers.get(data?.id);
    if (
      !link ||
      !transfer?.selected ||
      transfer.to !== client.id ||
      transfer.completing
    ) {
      return;
    }
    transfer.completing = true;

    const { sender, receiver } = transfer;
    let historySaved: boolean | undefined;
    // History belongs to accounts, so two guests leave nothing behind.
    if (this.devices && !(sender.guest && receiver.guest)) {
      try {
        await this.devices.record({
          id: randomUUID(),
          senderId: sender.deviceId,
          receiverId: receiver.deviceId,
          senderName: sender.name,
          receiverName: receiver.name,
          files: transfer.selected,
          completedAt: new Date(),
        });
        historySaved = true;
      } catch {
        console.error('ZapShare could not save completed transfer history.');
        historySaved = false;
      }
    }
    this.endTransfer(link, transfer, 'completed', historySaved);
  }

  disconnect(client: Socket) {
    const link = this.links.get(client.id);
    if (link) this.endLink(link, 'disconnected');
  }

  private other(link: Link, socketId: string): string {
    return link.initiator === socketId ? link.host : link.initiator;
  }

  private endTransfer(
    link: Link,
    transfer: Transfer,
    reason: EndReason,
    historySaved?: boolean,
  ) {
    if (!link.transfers.delete(transfer.id)) return;
    clearTimeout(transfer.timeout);
    this.server.to([transfer.from, transfer.to]).emit('files-ended', {
      id: transfer.id,
      reason,
      ...(historySaved === undefined ? {} : { historySaved }),
    });
  }

  private endLink(link: Link, reason: EndReason) {
    if (this.links.get(link.initiator) !== link) return;
    clearTimeout(link.timeout);
    // A transfer that is being saved reports its own result when done.
    for (const transfer of link.transfers.values()) {
      if (!transfer.completing)
        this.endTransfer(link, transfer, 'disconnected');
    }
    this.links.delete(link.initiator);
    this.links.delete(link.host);
    this.server
      .to([link.initiator, link.host])
      .emit('connection-ended', { id: link.id, reason });
    this.onChange();
  }
}
