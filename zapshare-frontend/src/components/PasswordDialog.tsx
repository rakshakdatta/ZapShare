'use client';

import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import { changePassword } from '@/lib/device';

const empty = { current: '', next: '', confirm: '' };
const fields = [
  { key: 'current', label: 'Current password', autoComplete: 'current-password' },
  { key: 'next', label: 'New password', autoComplete: 'new-password' },
  { key: 'confirm', label: 'Confirm new password', autoComplete: 'new-password' },
] as const;

// A button that opens the change-password form in a pop-up.
export default function PasswordDialog({ username }: { username: string }) {
  // The browser's own dialog traps focus and closes on Escape.
  const dialog = useRef<HTMLDialogElement>(null);
  const [passwords, setPasswords] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function submit() {
    if (passwords.next !== passwords.confirm) {
      setError('The new passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await changePassword(passwords.current, passwords.next);
      dialog.current?.close();
      setDone(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update the password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="transfer-panel space-y-3" aria-label="Password">
      <h2 className="font-semibold">Password</h2>
      <p className="text-sm text-muted">Changing it logs out your other devices.</p>
      <button
        type="button"
        className="transfer-button transfer-button-primary"
        onClick={() => {
          setDone(false);
          dialog.current?.showModal();
        }}
      >
        Update password
      </button>
      {done && <p role="status" className="text-sm text-success">Password updated.</p>}

      <dialog
        ref={dialog}
        aria-labelledby="password-title"
        // Clear what was typed however the pop-up was closed.
        onClose={() => {
          setPasswords(empty);
          setError('');
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-outline bg-surface p-0 text-foreground backdrop:bg-black/65"
      >
        <form
          className="space-y-3 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="password-title" className="text-lg font-semibold">Update password</h2>
            <button type="button" aria-label="Close" className="transfer-button size-11 rounded-full p-0 hover:bg-accent-surface" onClick={() => dialog.current?.close()}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {/* Lets password managers know which account is changing. */}
          <input type="text" autoComplete="username" value={username} readOnly hidden />
          {fields.map(({ key, label, autoComplete }) => (
            <label key={key} className="block space-y-1.5 text-sm">
              <span className="text-muted">{label}</span>
              <input
                type="password"
                className="transfer-field"
                autoComplete={autoComplete}
                required
                minLength={key === 'current' ? undefined : 8}
                maxLength={128}
                value={passwords[key]}
                onChange={(event) => setPasswords({ ...passwords, [key]: event.target.value })}
              />
            </label>
          ))}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="transfer-button transfer-button-secondary" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="submit" className="transfer-button transfer-button-primary" disabled={busy}>
              {busy ? 'Updating…' : 'Update'}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
