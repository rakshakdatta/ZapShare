'use client';

import { Camera } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import AppHeader from '@/components/AppHeader';
import Avatar from '@/components/Avatar';
import PasswordDialog from '@/components/PasswordDialog';
import { useAccount } from '@/hooks/useAccount';
import { removePhoto, updateAccount, uploadPhoto } from '@/lib/device';

type Result = { ok: boolean; text: string } | null;

const message = (failure: unknown) => (failure instanceof Error ? failure.message : 'Something went wrong.');

function Feedback({ result }: { result: Result }) {
  if (!result) return null;
  return <p role={result.ok ? 'status' : 'alert'} className={`text-sm ${result.ok ? 'text-success' : 'text-danger'}`}>{result.text}</p>;
}

// Crop to a square and shrink before uploading, so any photo stays small.
async function squarePhoto(file: File) {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  canvas.getContext('2d')!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 256, 256);
  image.close();
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not read that image.'))), 'image/jpeg', 0.85);
  });
}

function Field({ label, ...input }: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="text-muted">{label}</span>
      <input {...input} className="transfer-field" />
    </label>
  );
}

export default function ProfilePage() {
  const router = useRouter();
  const { account, setAccount, error } = useAccount();
  const inputId = useId();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [photoResult, setPhotoResult] = useState<Result>(null);
  const [accountResult, setAccountResult] = useState<Result>(null);

  useEffect(() => setVersion(Date.now()), []);
  useEffect(() => {
    if (account === null && !error) router.replace('/sign-in');
  }, [account, error, router]);
  useEffect(() => {
    if (!account) return;
    setName(account.name);
    setUsername(account.username);
  }, [account]);

  async function run(report: (result: Result) => void, action: () => Promise<string>) {
    setBusy(true);
    report(null);
    try {
      report({ ok: true, text: await action() });
    } catch (failure) {
      report({ ok: false, text: message(failure) });
    } finally {
      setBusy(false);
    }
  }

  const changed = account && (name.trim() !== account.name || username.trim().toLowerCase() !== account.username);

  return (
    <div className="min-h-screen">
      <AppHeader title="Profile" account={account} version={version} onLoggedOut={() => router.replace('/')} />
      <main className="mx-auto max-w-[1000px] px-4 py-6">
        {error && <p role="alert" className="transfer-panel text-sm text-danger">{error}</p>}
        {account && (
          <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.4fr_1.4fr]">
            <section className="transfer-panel flex flex-col items-center gap-3 text-center" aria-label="Profile photo">
              <Avatar account={account} size={96} version={version} />
              <div>
                <p className="font-semibold wrap-anywhere">{account.name}</p>
                <p className="text-sm text-muted wrap-anywhere">@{account.username}</p>
                {account.email && <p className="text-xs text-muted wrap-anywhere">{account.email}</p>}
              </div>
              <input
                id={inputId}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="peer sr-only"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  void run(setPhotoResult, async () => {
                    await uploadPhoto(await squarePhoto(file));
                    setVersion(Date.now());
                    setAccount({ ...account, hasPhoto: true });
                    return 'Photo updated.';
                  });
                }}
              />
              <label htmlFor={inputId} className="transfer-button transfer-button-secondary cursor-pointer rounded-full peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                <Camera size={16} aria-hidden="true" /> {account.hasPhoto ? 'Change photo' : 'Add photo'}
              </label>
              {account.hasPhoto && (
                <button
                  type="button"
                  className="transfer-link min-h-11"
                  disabled={busy}
                  onClick={() => void run(setPhotoResult, async () => {
                    await removePhoto();
                    setAccount({ ...account, hasPhoto: false });
                    return 'Photo removed.';
                  })}
                >
                  Remove photo
                </button>
              )}
              <Feedback result={photoResult} />
            </section>

            <form
              className="transfer-panel space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void run(setAccountResult, async () => {
                  setAccount(await updateAccount(name.trim(), username.trim()));
                  return 'Changes saved.';
                });
              }}
            >
              <h2 className="font-semibold">Account</h2>
              <Field label="Display name" value={name} required maxLength={80} onChange={(event) => setName(event.target.value)} />
              <Field label="Username" value={username} required minLength={3} maxLength={32} autoCapitalize="none" onChange={(event) => setUsername(event.target.value)} />
              <button type="submit" className="transfer-button transfer-button-primary" disabled={busy || !changed || !name.trim()}>
                Save changes
              </button>
              <Feedback result={accountResult} />
            </form>

            <PasswordDialog username={account.username} />
          </div>
        )}
      </main>
    </div>
  );
}
