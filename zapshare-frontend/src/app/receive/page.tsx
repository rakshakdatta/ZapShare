'use client';

import { Radio } from 'lucide-react';
import ConnectedPanel from '@/components/ConnectedPanel';
import TransferList from '@/components/TransferList';
import TransferShell from '@/components/TransferShell';
import { usePeerLink } from '@/hooks/usePeerLink';

// The device that waits with a code until someone asks to connect.
export default function ReceivePage() {
  const peer = usePeerLink('receiver');
  const { link } = peer;

  return (
    <TransferShell mode="receive" status={peer.status} connected={link.state !== 'idle'}>
      <div className="space-y-3.5">
        {peer.notice && <p role="alert" className="transfer-panel text-sm text-muted">{peer.notice}</p>}

        {link.state === 'idle' && peer.code && (
          <section className="transfer-panel flex flex-wrap items-center justify-between gap-x-5 gap-y-3" aria-label="Receiver code">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-surface text-accent">
                <Radio size={20} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-semibold">Your receiver code</h2>
                <p className="mt-0.5 text-xs text-muted">Leave this page open so another device can connect.</p>
              </div>
            </div>
            <p className="rounded-lg bg-background px-3 py-1.5 font-mono text-[26px] leading-none font-semibold tracking-[0.14em] text-accent" data-receiver-code>
              {peer.code}
            </p>
          </section>
        )}

        {link.state === 'incoming' && (
          <section className="transfer-panel" aria-labelledby="incoming-connection">
            <h2 id="incoming-connection" className="font-semibold">{link.name} wants to connect</h2>
            <p className="mt-1 text-sm text-muted">Accept only devices you trust. You still choose which files to receive.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="transfer-button transfer-button-primary" onClick={() => void peer.respondConnection(true)}>
                Accept
              </button>
              <button type="button" className="transfer-button transfer-button-secondary" onClick={() => void peer.respondConnection(false)}>
                Decline
              </button>
            </div>
          </section>
        )}

        <ConnectedPanel peer={peer} />
        <TransferList peer={peer} />
      </div>
    </TransferShell>
  );
}
