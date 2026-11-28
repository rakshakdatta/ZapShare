'use client';

import { Laptop, Radio, Smartphone } from 'lucide-react';
import { useState } from 'react';
import ConnectedPanel from '@/components/ConnectedPanel';
import TransferList from '@/components/TransferList';
import TransferShell from '@/components/TransferShell';
import { usePeerLink } from '@/hooks/usePeerLink';

// The device that starts a connection.
export default function SendPage() {
  const peer = usePeerLink('sender');
  const [code, setCode] = useState('');
  const { link } = peer;
  const nameFor = (value: string) =>
    peer.receivers.find((candidate) => candidate.code === value)?.name ?? `device ${value}`;

  return (
    <TransferShell mode="send" status={peer.status} connected={link.state !== 'idle'}>
      <div className="space-y-3.5">
        {peer.notice && <p role="alert" className="transfer-panel text-sm text-muted">{peer.notice}</p>}

        {link.state === 'idle' && (
          <section className="transfer-panel" aria-labelledby="nearby-devices">
            <h2 id="nearby-devices" className="font-semibold">Nearby devices</h2>
            <p className="mt-1 text-sm text-muted">Pick a device to connect. You can both send files afterwards.</p>
            {peer.receivers.length === 0 ? (
              <div className="mt-3 flex items-center gap-3 rounded-lg border border-outline p-3">
                <Radio size={19} className="shrink-0 text-accent" aria-hidden="true" />
                <div>
                  <p className="text-sm">No devices found</p>
                  <p className="mt-0.5 text-xs text-muted">Open Receive on the other device.</p>
                </div>
              </div>
            ) : (
              <ul className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                {peer.receivers.map((candidate) => {
                  const DeviceIcon = /android|iphone|ipad/i.test(candidate.name) ? Smartphone : Laptop;
                  return (
                    <li key={candidate.code}>
                      <button
                        type="button"
                        disabled={candidate.busy || peer.status !== 'ready'}
                        onClick={() => void peer.connect(candidate.code, candidate.name)}
                        className="flex min-h-13 w-full items-center gap-3 rounded-lg border border-outline px-3 py-2 text-left text-sm enabled:hover:bg-accent-surface disabled:cursor-not-allowed disabled:opacity-65 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                      >
                        <DeviceIcon size={16} className="shrink-0 text-accent" aria-hidden="true" />
                        <span className="min-w-0 flex-1 wrap-anywhere">
                          <span className="block">{candidate.name}</span>
                          <span className="block text-xs text-muted">{candidate.busy ? 'Busy' : 'Tap to connect'}</span>
                        </span>
                        <span className="font-mono text-xs text-muted">{candidate.code}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void peer.connect(code, nameFor(code));
              }}
            >
              <label className="block text-xs text-muted" htmlFor="receiver-code">
                Or enter a six-digit code
                <input
                  id="receiver-code"
                  className="mt-1 block min-h-11 w-36 rounded-lg border border-outline bg-background px-3 font-mono text-base tracking-wider text-foreground focus-visible:outline-2 focus-visible:outline-accent"
                  value={code}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                />
              </label>
              <button
                type="submit"
                className="transfer-button transfer-button-primary"
                disabled={code.length !== 6 || peer.status !== 'ready'}
              >
                Connect
              </button>
            </form>
          </section>
        )}

        {link.state === 'requesting' && (
          <section className="transfer-panel flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-sm">Waiting for {link.name} to accept…</p>
            <button type="button" className="transfer-button transfer-button-secondary" onClick={peer.disconnect}>
              Cancel
            </button>
          </section>
        )}

        <ConnectedPanel peer={peer} />
        <TransferList peer={peer} />
      </div>
    </TransferShell>
  );
}
