'use client';

import { Laptop, User } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import AppHeader from '@/components/AppHeader';
import ConnectedPanel from '@/components/ConnectedPanel';
import Orbit from '@/components/Orbit';
import TransferList from '@/components/TransferList';
import { useAccount } from '@/hooks/useAccount';
import { usePeerLink } from '@/hooks/usePeerLink';
import { loadGuestName, saveGuestName } from '@/lib/guest';

export default function HomePage() {
  const { account, refresh, error } = useAccount();
  const [guestName, setGuestName] = useState('');
  const [code, setCode] = useState('');
  const [entering, setEntering] = useState(false);
  // How to draw the other device while connecting and connected.
  const other = useRef({ phone: false, guest: false });

  useEffect(() => setGuestName(loadGuestName()), []);

  // Wait to know whether this is an account or a guest before going online.
  const name = account === undefined ? '' : account?.name ?? guestName;
  const peer = usePeerLink(name, () => void refresh());
  const { link } = peer;
  const linked = link.state === 'connecting' || link.state === 'connected';
  const incomingName = link.state === 'incoming' ? link.name : '';

  useEffect(() => {
    // Remember what kind of device is asking, to draw it once connected.
    if (!incomingName) return;
    const device = peer.devices.find((candidate) => candidate.name === incomingName);
    other.current = { phone: device?.kind === 'phone', guest: device?.guest ?? false };
  }, [incomingName, peer.devices]);

  const offline = peer.status === 'offline';

  return (
    <div className="min-h-screen">
      <AppHeader
        account={account}
        guestName={guestName}
        connected={link.state !== 'idle'}
        onLoggedOut={() => void refresh()}
        onRenameGuest={(next) => {
          saveGuestName(next);
          setGuestName(next);
        }}
      />
      <main className="mx-auto max-w-[760px] space-y-4 px-4 py-6">
        {(offline || error) && (
          <p role="alert" className="transfer-panel text-sm text-danger">
            Check that the ZapShare backend is running and this device can reach the host.
          </p>
        )}
        {peer.notice && <p role="status" className="transfer-panel text-center text-sm text-muted">{peer.notice}</p>}

        {link.state === 'idle' && (
          <>
            <div className="text-center">
              <h1 className="text-2xl font-bold tracking-tight">
                {peer.devices.length ? 'Choose a device to connect' : 'Looking for devices'}
              </h1>
              <p className="mt-1 text-sm text-muted">
                {peer.devices.length
                  ? `${peer.devices.length} nearby`
                  : 'Open ZapShare on another device on this network.'}
              </p>
            </div>
            <Orbit
              devices={peer.devices}
              disabled={peer.status !== 'ready'}
              onConnect={(device) => {
                other.current = { phone: device.kind === 'phone', guest: device.guest };
                void peer.connect(device.code, device.name);
              }}
            />
            <section className="transfer-panel flex flex-wrap items-center justify-between gap-3" aria-label="Connect with a code">
              <div>
                <p className="text-xs text-muted">Your code</p>
                <p className="font-mono text-2xl font-semibold tracking-[0.14em] text-accent" data-code>{peer.code ?? '······'}</p>
              </div>
              {entering ? (
                <form
                  className="flex items-center gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const device = peer.devices.find((candidate) => candidate.code === code);
                    other.current = { phone: device?.kind === 'phone', guest: device?.guest ?? false };
                    void peer.connect(code, device?.name ?? `device ${code}`);
                    setCode('');
                    setEntering(false);
                  }}
                >
                  <input
                    autoFocus
                    aria-label="Six-digit code of the other device"
                    className="transfer-field w-32 font-mono tracking-wider"
                    value={code}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={6}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                  />
                  <button type="submit" className="transfer-button transfer-button-primary" disabled={code.length !== 6 || peer.status !== 'ready'}>
                    Connect
                  </button>
                </form>
              ) : (
                <button type="button" className="transfer-button transfer-button-secondary rounded-full" onClick={() => setEntering(true)}>
                  Enter a code
                </button>
              )}
            </section>
          </>
        )}

        {(link.state === 'requesting' || link.state === 'incoming') && (
          <section className="transfer-panel flex flex-col items-center gap-3 py-10 text-center">
            <span className={`grid size-20 place-items-center rounded-full bg-accent-surface text-accent ${link.state === 'requesting' ? 'border-2 border-dashed border-accent' : ''}`}>
              {other.current.guest ? <User size={30} aria-hidden="true" /> : <Laptop size={30} aria-hidden="true" />}
            </span>
            {link.state === 'requesting' ? (
              <>
                <p role="status" className="font-medium wrap-anywhere">Waiting for {link.name}…</p>
                <button type="button" className="transfer-button transfer-button-secondary rounded-full" onClick={peer.disconnect}>Cancel</button>
              </>
            ) : (
              <>
                <h1 className="text-lg font-semibold wrap-anywhere">{link.name} wants to connect</h1>
                <p className="text-sm text-muted">Accept only devices you trust. You still choose which files to receive.</p>
                <div className="flex gap-2">
                  <button type="button" className="transfer-button transfer-button-secondary rounded-full" onClick={() => void peer.respondConnection(false)}>Decline</button>
                  <button type="button" className="transfer-button transfer-button-primary rounded-full px-8" onClick={() => void peer.respondConnection(true)}>Accept</button>
                </div>
              </>
            )}
          </section>
        )}

        <ConnectedPanel peer={peer} self={!account} other={other.current} />
        <TransferList peer={peer} from={linked ? link.name : 'The other device'} />
      </main>
    </div>
  );
}
