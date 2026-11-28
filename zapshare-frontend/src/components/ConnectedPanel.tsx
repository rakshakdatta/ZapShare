'use client';

import { Laptop, Plus, Smartphone, User } from 'lucide-react';
import { useId } from 'react';
import { currentFile } from '@/components/TransferList';
import type { PeerLink } from '@/hooks/usePeerLink';

export type NodeKind = { phone: boolean; guest: boolean };
type Props = { peer: PeerLink; self: boolean; other: NodeKind };

function Node({ label, phone, guest, color }: { label: string; color: string } & NodeKind) {
  const Icon = guest ? User : phone ? Smartphone : Laptop;
  return (
    <div className="flex w-24 shrink-0 flex-col items-center gap-1.5 text-center text-sm">
      <span className={`grid size-16 place-items-center rounded-full sm:size-20 ${color}`}>
        <Icon size={28} aria-hidden="true" />
      </span>
      <span className="line-clamp-2 leading-tight wrap-anywhere">{label}</span>
    </div>
  );
}

// Both devices see this while connected. Either one can send.
// `self` says whether this device is a guest.
export default function ConnectedPanel({ peer, self, other }: Props) {
  const inputId = useId();
  const { link } = peer;
  if (link.state !== 'connecting' && link.state !== 'connected') return null;

  const connected = link.state === 'connected';
  const running = peer.transfers.filter(({ status }) => status === 'active');
  const outgoing = peer.transfers.some(({ direction, status }) =>
    direction === 'out' && status !== 'complete' && status !== 'failed',
  );
  const moving = running[0];
  const selfIsPhone = typeof navigator !== 'undefined' && /android|iphone|ipad|mobile/i.test(navigator.userAgent);

  return (
    <section className="space-y-5" aria-label="Connection">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className={`flex items-center gap-2 text-sm font-medium ${connected ? 'text-success' : 'text-warning'}`}>
          <span className="size-2 rounded-full bg-current" aria-hidden="true" />
          {connected ? 'Connected' : 'Connecting…'}
        </p>
        <button type="button" className="transfer-button text-danger hover:bg-accent-surface" onClick={peer.disconnect}>
          Disconnect
        </button>
      </div>

      <div className="flex items-center gap-2 sm:gap-4">
        <Node label="You" phone={selfIsPhone} guest={self} color="bg-accent-surface text-accent" />
        <div className="relative min-w-0 flex-1 self-start pt-8 sm:pt-10">
          <div className={`zap-link ${moving ? 'zap-link-active' : ''}`} style={{ animationDirection: moving?.direction === 'in' ? 'reverse' : 'normal' }} />
          {moving && (
            <p className="absolute top-8 left-1/2 max-w-full -translate-x-1/2 -translate-y-1/2 truncate rounded-full border border-outline bg-surface px-3 py-1 text-xs sm:top-10">
              {running.length > 1 ? '⇄ Both ways' : `${currentFile(moving).name} ${moving.direction === 'out' ? '→' : '←'}`}
            </p>
          )}
        </div>
        <Node label={link.name} {...other} color="bg-[#cecbf6] text-[#26215c]" />
      </div>

      {connected && (
        <div className="text-center">
          <input
            id={inputId}
            type="file"
            multiple
            disabled={outgoing}
            className="peer sr-only"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (files.length) void peer.offerFiles(files);
            }}
          />
          <label
            htmlFor={inputId}
            className="transfer-button transfer-button-primary max-w-full cursor-pointer rounded-full px-6 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-disabled:cursor-not-allowed peer-disabled:opacity-50"
          >
            <Plus size={18} aria-hidden="true" />
            <span className="truncate">Send files to {link.name}</span>
          </label>
          {outgoing && <p className="mt-2 text-xs text-muted">You can send more when the current files finish.</p>}
        </div>
      )}
    </section>
  );
}
