// Keeps track of which devices are online. Connections and file offers live in PeerLinks.
import { randomInt, randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { DeviceProfile } from '../../device/device.entity';
import type { DeviceService } from '../../device/device.service';
import { PeerLinks } from './peer-links';
import { DeviceKind, deviceName, Peer, Reply } from './signaling.types';

type Registration = { name?: string };
type Registered = Reply & { code?: string };

export class SignalingGateway {
  private readonly peers = new Map<string, Peer>();
  private readonly socketsByCode = new Map<string, string>();
  readonly links: PeerLinks;

  constructor(
    readonly server: Server,
    devices?: DeviceService,
  ) {
    this.links = new PeerLinks(
      server,
      this.peers,
      this.socketsByCode,
      () => this.publishDevices(),
      devices,
    );
  }

  // `profile` is set when the device is signed in. Without it, the device is a guest.
  attach(client: Socket, kind: DeviceKind, profile?: DeviceProfile) {
    client.on('register', (data: Registration, acknowledge?: unknown) => {
      const reply = this.register(client, data, kind, profile);
      if (typeof acknowledge === 'function') {
        (acknowledge as (result: Registered) => void)(reply);
      }
    });
    this.links.attach(client);
    client.on('disconnect', () => this.handleDisconnect(client));
  }

  register(
    client: Socket,
    data: Registration | undefined,
    kind: DeviceKind,
    profile?: DeviceProfile,
  ): Registered {
    // A signed-in device always uses the account's display name.
    const name = profile?.name ?? deviceName(data?.name);
    if (!name) return { ok: false, error: 'Enter a device name.' };

    const existing = this.peers.get(client.id);
    if (existing) {
      // Registering again is how a guest changes their name.
      existing.name = name;
      this.publishDevices();
      return { ok: true, code: existing.code };
    }

    let code: string;
    do {
      code = randomInt(100000, 1000000).toString();
    } while (this.socketsByCode.has(code));
    this.socketsByCode.set(code, client.id);
    this.peers.set(client.id, {
      name,
      code,
      kind,
      deviceId: profile?.id ?? `guest:${randomUUID()}`,
      guest: !profile,
    });
    this.publishDevices();
    return { ok: true, code };
  }

  renameDevice(id: string, name: string) {
    for (const peer of this.peers.values()) {
      if (peer.deviceId === id) peer.name = name;
    }
    this.publishDevices();
  }

  handleDisconnect(client: Socket) {
    this.links.disconnect(client);
    const peer = this.peers.get(client.id);
    if (!peer) return;
    this.socketsByCode.delete(peer.code);
    this.peers.delete(client.id);
    this.publishDevices();
  }

  private publishDevices() {
    this.server.emit(
      'devices',
      Array.from(this.peers, ([socketId, { code, name, kind, guest }]) => ({
        code,
        name,
        kind,
        guest,
        busy: this.links.has(socketId),
      })),
    );
  }
}
