import { Server, Socket } from 'socket.io';
import type { DeviceProfile } from '../../device/device.entity';
import type { DeviceService } from '../../device/device.service';
import { SignalingGateway } from './signaling.gateway';

describe('PeerLinks', () => {
  const a = { id: 'a' } as Socket;
  const b = { id: 'b' } as Socket;
  const stranger = { id: 'stranger' } as Socket;
  const first = '9877330e-0614-48e7-a83e-d93183ebd181';
  const second = 'baca9ddd-b447-43b2-8efc-ec4f763477e6';
  const files = [
    { name: 'one.txt', size: 1 },
    { name: 'two.txt', size: 2 },
    { name: 'three.txt', size: 3 },
  ];
  let gateway: SignalingGateway;
  let code: string;
  let delivered: jest.Mock<void, [string | string[], string, unknown]>;
  let record: jest.Mock<Promise<void>, [unknown]>;

  const profile = (id: string, name: string): DeviceProfile => ({ id, name });

  function last(event: string) {
    return delivered.mock.calls.filter(([, name]) => name === event).at(-1);
  }

  function connect(): string {
    expect(gateway.links.requestConnection(a, { code }).ok).toBe(true);
    const { id } = last('incoming-connection')![2] as { id: string };
    expect(gateway.links.respondConnection(b, { id, accept: true }).ok).toBe(
      true,
    );
    return id;
  }

  beforeEach(() => {
    delivered = jest.fn<void, [string | string[], string, unknown]>();
    record = jest.fn<Promise<void>, [unknown]>().mockResolvedValue();
    const server = {
      to: (destination: string | string[]) => ({
        emit: (event: string, data: unknown) =>
          delivered(destination, event, data),
      }),
      emit: jest.fn(),
    } as unknown as Server;
    gateway = new SignalingGateway(server, {
      record,
    } as unknown as DeviceService);

    gateway.register(a, {}, 'phone', profile('p1', 'Phone'));
    gateway.register(stranger, { name: 'Tablet' }, 'phone');
    code = gateway.register(b, {}, 'computer', profile('p2', 'Laptop')).code!;
  });

  afterEach(() => {
    for (const client of [a, b, stranger]) gateway.handleDisconnect(client);
  });

  it('connects only after the other device accepts', () => {
    expect(gateway.links.requestConnection(a, { code }).ok).toBe(true);
    const { id } = last('incoming-connection')![2] as { id: string };

    expect(gateway.links.offerFiles(a, { id: first, files }).ok).toBe(false);
    expect(gateway.links.respondConnection(a, { id, accept: true }).ok).toBe(
      false,
    );
    expect(gateway.links.respondConnection(b, { id, accept: true }).ok).toBe(
      true,
    );
    expect(last('connection-accepted')).toEqual([
      ['a', 'b'],
      'connection-accepted',
      { id },
    ]);
    expect(gateway.links.requestConnection(stranger, { code }).ok).toBe(false);
  });

  it('forwards WebRTC setup between the connected devices only', () => {
    const id = connect();
    const offer = { id, type: 'offer', data: 'offer-sdp' };
    const answer = { id, type: 'answer', data: 'answer-sdp' };

    gateway.links.signal(stranger, offer);
    gateway.links.signal(b, offer);
    gateway.links.signal(a, offer);
    gateway.links.signal(b, answer);

    expect(
      delivered.mock.calls.filter(([, name]) => name === 'connection-signal'),
    ).toEqual([
      ['b', 'connection-signal', offer],
      ['a', 'connection-signal', answer],
    ]);
  });

  it('sends and records only the chosen files', async () => {
    connect();
    expect(gateway.links.offerFiles(a, { id: first, files }).ok).toBe(true);
    for (const accepted of [[0, 0], [3], [-1], [0.5]]) {
      expect(gateway.links.respondFiles(b, { id: first, accepted }).ok).toBe(
        false,
      );
    }
    expect(gateway.links.respondFiles(a, { id: first, accepted: [0] }).ok).toBe(
      false,
    );
    expect(
      gateway.links.respondFiles(b, { id: first, accepted: [2, 0] }).ok,
    ).toBe(true);
    expect(last('files-response')).toEqual([
      'a',
      'files-response',
      { id: first, accepted: [0, 2] },
    ]);

    await gateway.links.filesReceived(a, { id: first });
    expect(record).not.toHaveBeenCalled();
    await gateway.links.filesReceived(b, { id: first });

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        senderId: 'p1',
        receiverId: 'p2',
        files: [files[0], files[2]],
      }),
    );
    expect(last('files-ended')?.[2]).toEqual({
      id: first,
      reason: 'completed',
      historySaved: true,
    });
    // The connection stays open for the next files.
    expect(gateway.links.offerFiles(a, { id: second, files }).ok).toBe(true);
  });

  it('lets both devices send at the same time', () => {
    connect();
    expect(gateway.links.offerFiles(a, { id: first, files }).ok).toBe(true);
    expect(gateway.links.offerFiles(a, { id: second, files }).ok).toBe(false);
    expect(gateway.links.offerFiles(b, { id: first, files }).ok).toBe(false);
    expect(gateway.links.offerFiles(b, { id: second, files }).ok).toBe(true);
    expect(last('incoming-files')?.[0]).toBe('a');
  });

  it('declines or cancels files without closing the connection', () => {
    connect();
    gateway.links.offerFiles(a, { id: first, files });
    gateway.links.respondFiles(b, { id: first, accepted: [] });
    expect(last('files-ended')?.[2]).toEqual({
      id: first,
      reason: 'declined',
    });

    gateway.links.offerFiles(a, { id: second, files });
    gateway.links.cancelFiles(b, { id: second });
    expect(last('files-ended')?.[2]).toEqual({
      id: second,
      reason: 'cancelled',
    });
    expect(gateway.links.has('a')).toBe(true);
    expect(last('connection-ended')).toBeUndefined();
  });

  it('ends transfers and frees both devices on disconnect', () => {
    const id = connect();
    gateway.links.offerFiles(a, { id: first, files });
    gateway.links.disconnect(b);

    expect(last('files-ended')?.[2]).toEqual({
      id: first,
      reason: 'disconnected',
    });
    expect(last('connection-ended')).toEqual([
      ['a', 'b'],
      'connection-ended',
      { id, reason: 'disconnected' },
    ]);
    expect(gateway.links.requestConnection(a, { code }).ok).toBe(true);
  });

  it('saves history for a guest and an account, but not for two guests', async () => {
    const guestHost = { id: 'guest-host' } as Socket;
    const hostCode = gateway.register(
      guestHost,
      { name: 'Windows · Chrome' },
      'computer',
    ).code!;

    for (const [client, id, saved] of [
      [stranger, first, false],
      [a, second, true],
    ] as const) {
      expect(
        gateway.links.requestConnection(client, { code: hostCode }).ok,
      ).toBe(true);
      const link = last('incoming-connection')![2] as { id: string };
      gateway.links.respondConnection(guestHost, { id: link.id, accept: true });
      gateway.links.offerFiles(client, { id, files });
      gateway.links.respondFiles(guestHost, { id, accepted: [0] });
      await gateway.links.filesReceived(guestHost, { id });
      expect(record).toHaveBeenCalledTimes(saved ? 1 : 0);
      gateway.links.disconnect(client);
    }
    gateway.handleDisconnect(guestHost);
  });

  it('refuses a connection to your own code', () => {
    expect(gateway.links.requestConnection(b, { code }).ok).toBe(false);
  });

  it('expires an unanswered request', () => {
    jest.useFakeTimers();
    try {
      gateway.links.requestConnection(a, { code });
      jest.advanceTimersByTime(90_000);
      expect(last('connection-ended')?.[2]).toMatchObject({
        reason: 'expired',
      });
      expect(gateway.links.has('b')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});
