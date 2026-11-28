'use client';

import { ArrowLeft, History, LogIn, LogOut, Pencil, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import Avatar from '@/components/Avatar';
import Logo from '@/components/Logo';
import { logOut } from '@/lib/device';
import type { Profile } from '@/lib/device';

type Props = {
  account?: Profile | null;
  // Set on inner pages to show a back link and title instead of the logo.
  title?: string;
  guestName?: string;
  onRenameGuest?: (name: string) => void;
  onLoggedOut?: () => void;
  // Leaving the page would drop the connection, so the menu is hidden.
  connected?: boolean;
  version?: number;
};

const itemClass = 'transfer-button w-full justify-start hover:bg-accent-surface';

export default function AppHeader({
  account, title, guestName, onRenameGuest, onLoggedOut, connected = false, version,
}: Props) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && menu.current) menu.current.open = false;
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  function closeMenu() {
    if (menu.current) menu.current.open = false;
    setRenaming(false);
  }

  async function leave() {
    setError('');
    try {
      await logOut();
      closeMenu();
      onLoggedOut?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not log out.');
    }
  }

  const name = account ? account.name : guestName;

  return (
    <header className="border-b border-outline bg-surface">
      <div className="mx-auto flex min-h-16 max-w-[1060px] items-center justify-between gap-3 px-4 py-2 sm:px-6">
        {title ? (
          <Link href="/" className="flex min-h-11 items-center gap-2 font-bold">
            <ArrowLeft size={18} aria-hidden="true" /> {title}
          </Link>
        ) : (
          <Logo />
        )}
        {!connected && account !== undefined && (
          <details ref={menu} className="relative">
            <summary
              aria-label="Account menu"
              className="cursor-pointer list-none rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden"
            >
              <Avatar account={account} version={version} />
            </summary>
            <div className="absolute top-full right-0 z-20 mt-2 w-60 rounded-xl border border-outline bg-surface p-2 shadow-lg">
              <div className="border-b border-outline px-2 pb-2">
                <p className="font-semibold wrap-anywhere">{name}</p>
                <p className="text-xs text-muted">{account ? `@${account.username}` : 'Guest'}</p>
              </div>
              {account ? (
                <div className="pt-1">
                  <Link href="/profile" onClick={closeMenu} className={itemClass}>
                    <UserRound size={16} aria-hidden="true" /> Profile
                  </Link>
                  <Link href="/history" onClick={closeMenu} className={itemClass}>
                    <History size={16} aria-hidden="true" /> History
                  </Link>
                  <button type="button" className={`${itemClass} text-danger`} onClick={() => void leave()}>
                    <LogOut size={16} aria-hidden="true" /> Log out
                  </button>
                </div>
              ) : (
                <div className="pt-1">
                  {onRenameGuest && (renaming ? (
                    <form
                      className="space-y-2 p-1"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!draft.trim()) return;
                        onRenameGuest(draft.trim());
                        closeMenu();
                      }}
                    >
                      <input
                        autoFocus
                        aria-label="Your name"
                        className="transfer-field"
                        maxLength={80}
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                      />
                      <button type="submit" className="transfer-button transfer-button-primary w-full" disabled={!draft.trim()}>
                        Save name
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className={itemClass}
                      onClick={() => {
                        setDraft(guestName ?? '');
                        setRenaming(true);
                      }}
                    >
                      <Pencil size={16} aria-hidden="true" /> Change name
                    </button>
                  ))}
                  <Link href="/sign-in" onClick={closeMenu} className={itemClass}>
                    <LogIn size={16} aria-hidden="true" /> Log in or sign up
                  </Link>
                </div>
              )}
              {error && <p role="alert" className="px-3 py-2 text-xs text-danger">{error}</p>}
            </div>
          </details>
        )}
      </div>
    </header>
  );
}
