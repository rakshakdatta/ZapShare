'use client';

import { Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import Logo from '@/components/Logo';
import { logIn, signUp } from '@/lib/device';

// One background across the whole page: rings and a path between two points.
function Backdrop() {
  return (
    <svg aria-hidden="true" className="absolute inset-0 size-full" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice">
      <g fill="none" stroke="#2d3152">
        {[90, 170, 260, 360, 470].map((radius) => <circle key={radius} cx="150" cy="330" r={radius} />)}
      </g>
      <path d="M70 292Q270 130 590 40" fill="none" stroke="#6c66c9" strokeWidth="1.5" strokeDasharray="4 8" />
      <g fill="#b9b8ff">
        <circle cx="70" cy="292" r="5" />
        <circle cx="590" cy="40" r="5" />
      </g>
    </svg>
  );
}

type FieldProps = React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode };

function Field({ label, ...input }: FieldProps) {
  return (
    <label className="block space-y-1.5 text-sm font-medium">
      <span>{label}</span>
      <input {...input} className="transfer-field font-normal" />
    </label>
  );
}

export default function AuthScreen({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter();
  const isSignup = mode === 'signup';
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (isSignup) await signUp(username.trim(), email.trim(), password);
      else await logIn(identifier.trim(), password);
      router.replace('/');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not access your account.');
      setBusy(false);
    }
  }

  return (
    <main className="relative min-h-dvh overflow-hidden">
      <Backdrop />
      <div className="relative mx-auto grid min-h-dvh max-w-[960px] content-center items-center gap-8 px-4 py-8 md:grid-cols-2 md:gap-16">
        <div className="flex flex-col items-center md:items-start">
          <Logo large />
          <p className="mt-6 hidden font-serif text-5xl leading-[1.08] md:block">
            {isSignup ? <>Keep every<br />transfer.</> : <>Pass it across<br />in a flash.</>}
          </p>
          <p className="mt-3 hidden text-muted md:block">
            {isSignup ? 'Sign up to save your history.' : 'Device to device, on your own network.'}
          </p>
        </div>
        <form
          className="transfer-panel mx-auto w-full max-w-sm space-y-4 p-6 sm:p-6"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <h1 className="text-2xl font-bold tracking-tight">{isSignup ? 'Create account' : 'Log in'}</h1>
          {isSignup ? (
            <>
              <Field label="Username" autoCapitalize="none" autoComplete="username" required minLength={3} maxLength={32} value={username} onChange={(event) => setUsername(event.target.value)} />
              <Field label={<>Email <span className="font-normal text-muted">(optional)</span></>} type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
            </>
          ) : (
            <Field label="Username or email" autoCapitalize="none" autoComplete="username" required maxLength={254} value={identifier} onChange={(event) => setIdentifier(event.target.value)} />
          )}
          <div className="relative">
            <Field
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              required
              maxLength={128}
              minLength={isSignup ? 8 : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-0 bottom-0 grid size-11 place-items-center rounded-lg text-muted focus-visible:outline-2 focus-visible:outline-accent"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {isSignup && <p className="text-xs text-muted">Use at least 8 characters.</p>}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button type="submit" disabled={busy} className="transfer-button transfer-button-primary w-full">
            {busy ? 'Please wait…' : isSignup ? 'Sign up' : 'Log in'}
          </button>
          <Link href="/" className="transfer-button transfer-button-secondary w-full">Continue as guest</Link>
          <p className="text-center text-sm text-muted">
            {isSignup ? 'Have an account? ' : 'New here? '}
            <Link href={isSignup ? '/sign-in' : '/sign-up'} className="transfer-link">
              {isSignup ? 'Log in' : 'Create an account'}
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}
