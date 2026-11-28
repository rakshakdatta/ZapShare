'use client';

import { ArrowDownLeft, ArrowUpRight, ChevronDown, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import AppHeader from '@/components/AppHeader';
import TransferFileRow from '@/components/TransferFileRow';
import { useAccount } from '@/hooks/useAccount';
import { loadHistory } from '@/lib/device';
import type { Direction, HistoryEntry } from '@/lib/device';
import { formatBytes, totalBytes } from '@/lib/transfer';

const views: { key: Direction; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'sent', label: 'Sent' },
  { key: 'received', label: 'Received' },
];
const columns = 'sm:grid sm:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)] sm:items-center sm:gap-3';

function Entry({ entry }: { entry: HistoryEntry }) {
  const [open, setOpen] = useState(false);
  const sent = entry.direction === 'sent';
  const many = entry.files.length > 1;
  const Icon = sent ? ArrowUpRight : ArrowDownLeft;
  const title = many ? `${entry.files.length} files` : entry.files[0]?.name;
  const other = `${sent ? 'To' : 'From'} ${entry.otherName}`;
  const size = formatBytes(totalBytes(entry.files));
  const when = new Date(entry.completedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <li className="border-t border-outline first:border-t-0">
      <button
        type="button"
        disabled={!many}
        aria-expanded={many ? open : undefined}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 px-3 py-3 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent enabled:hover:bg-accent-surface/50"
      >
        <span className={`grid size-9 shrink-0 place-items-center rounded-xl bg-background ${sent ? 'text-accent' : 'text-success'}`}>
          <Icon size={18} aria-label={sent ? 'Sent' : 'Received'} />
        </span>
        <span className={`min-w-0 flex-1 ${columns}`}>
          <span className="block wrap-anywhere">{title}</span>
          {/* Narrow screens combine the details on one line. */}
          <span className="block text-xs text-muted sm:hidden">{other} · {size} · {when}</span>
          <span className="hidden wrap-anywhere text-muted sm:block">{other}</span>
          <span className="hidden text-muted sm:block">{size}</span>
          <time dateTime={entry.completedAt} className="hidden text-muted sm:block">{when}</time>
        </span>
        <ChevronDown size={16} aria-hidden="true" className={`shrink-0 ${many ? '' : 'invisible'} ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul className="border-t border-outline bg-background px-4">
          {entry.files.map((file, index) => <TransferFileRow key={index} file={file} />)}
        </ul>
      )}
    </li>
  );
}

export default function HistoryPage() {
  const router = useRouter();
  const { account, error: accountError } = useAccount();
  const [direction, setDirection] = useState<Direction>('all');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<HistoryEntry[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  // Ignores replies that arrive after the filters changed.
  const latest = useRef(0);
  const signedIn = Boolean(account);

  useEffect(() => {
    if (account === null && !accountError) router.replace('/sign-in');
  }, [account, accountError, router]);

  // Wait for typing to pause before searching.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  async function load(offset: number) {
    const request = ++latest.current;
    setBusy(true);
    setError('');
    if (offset === 0) setItems([]);
    try {
      const page = await loadHistory(direction, search, offset);
      if (request !== latest.current) return;
      setItems((previous) => offset === 0 ? page.items : [
        ...previous,
        ...page.items.filter((entry) => !previous.some(({ id }) => id === entry.id)),
      ]);
      setNextOffset(page.nextOffset);
    } catch (failure) {
      if (request === latest.current) setError(failure instanceof Error ? failure.message : 'Could not load history.');
    } finally {
      if (request === latest.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (signedIn) void load(0);
    // `load` reads the current filters, so only they need to trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, direction, search]);

  return (
    <div className="min-h-screen">
      <AppHeader title="History" account={account} onLoggedOut={() => router.replace('/')} />
      <main className="mx-auto max-w-[900px] space-y-4 px-4 py-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex rounded-full border border-outline bg-surface p-1" role="group" aria-label="Filter history">
            {views.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                aria-pressed={direction === key}
                onClick={() => setDirection(key)}
                className="min-h-10 flex-1 rounded-full px-5 text-sm focus-visible:outline-2 focus-visible:outline-accent aria-pressed:bg-accent aria-pressed:text-accent-ink"
              >
                {label}
              </button>
            ))}
          </div>
          <label className="relative block sm:w-64">
            <Search size={16} className="absolute top-3.5 left-3 text-muted" aria-hidden="true" />
            <input type="search" aria-label="Search file names" placeholder="Search files" maxLength={100} value={typed} onChange={(event) => setTyped(event.target.value)} className="transfer-field pl-9" />
          </label>
        </div>
        {(error || accountError) && <p role="alert" className="text-sm text-danger">{error || accountError}</p>}
        {items.length > 0 && (
          <section className="transfer-panel overflow-hidden p-0 sm:p-0">
            <div aria-hidden="true" className="hidden gap-3 border-b border-outline px-3 py-2 text-xs text-muted sm:flex">
              <span className="size-0 w-9" />
              <span className={`flex-1 ${columns}`}><span>File</span><span>Device</span><span>Size</span><span>When</span></span>
              <span className="w-4" />
            </div>
            <ul>{items.map((entry) => <Entry key={entry.id} entry={entry} />)}</ul>
          </section>
        )}
        {busy && signedIn && <p role="status" className="text-sm text-muted">Loading history…</p>}
        {!busy && !error && items.length === 0 && (
          <p className="transfer-panel text-center text-sm text-muted">
            {search ? 'No files match your search.' : 'No transfers yet.'}
          </p>
        )}
        {nextOffset !== null && !busy && (
          <button type="button" className="transfer-button transfer-button-secondary" onClick={() => void load(nextOffset)}>Load more</button>
        )}
      </main>
    </div>
  );
}
