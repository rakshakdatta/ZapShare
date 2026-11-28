import { Server, Socket } from 'socket.io';
import { SignalingGateway } from './signaling.gateway';
import { deviceKind } from './signaling.types';

describe('SignalingGateway', () => {
  const phone = { id: 'phone' } as Socket;
  const laptop = { id: 'laptop' } as Socket;
  let gateway: SignalingGateway;
  let broadcast: jest.Mock<void, [string, unknown]>;

  beforeEach(() => {
    broadcast = jest.fn<void, [string, unknown]>();
    const server = {
      to: () => ({ emit: jest.fn() }),
      emit: broadcast,
    } as unknown as Server;
    gateway = new SignalingGateway(server);
  });

  it('lists guests and accounts, and removes them when they leave', () => {
    const guest = gateway.register(
      phone,
      { name: ' Android · Chrome ' },
      'phone',
    );
    const member = gateway.register(laptop, { name: 'Ignored' }, 'computer', {
      id: 'p1',
      name: 'Asha',
    });
    expect(broadcast).toHaveBeenLastCalledWith('devices', [
      {
        code: guest.code,
        name: 'Android · Chrome',
        kind: 'phone',
        guest: true,
        busy: false,
      },
      {
        code: member.code,
        name: 'Asha',
        kind: 'computer',
        guest: false,
        busy: false,
      },
    ]);

    // A guest renames themselves and keeps the same code.
    expect(gateway.register(phone, { name: 'Blue phone' }, 'phone').code).toBe(
      guest.code,
    );
    gateway.handleDisconnect(phone);
    gateway.handleDisconnect(laptop);
    expect(broadcast).toHaveBeenLastCalledWith('devices', []);
  });

  it('rejects names that are empty or too long', () => {
    for (const name of [undefined, '  ', 'x'.repeat(81)]) {
      expect(gateway.register(phone, { name }, 'phone').ok).toBe(false);
    }
  });

  it('recognises phones from the browser description', () => {
    expect(deviceKind('Mozilla/5.0 (Linux; Android 14) Mobile')).toBe('phone');
    expect(deviceKind('Mozilla/5.0 (Windows NT 10.0)')).toBe('computer');
  });
});
