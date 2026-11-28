/* eslint-disable @next/next/no-img-element -- The photo comes from the backend with the session cookie. */
import { User } from 'lucide-react';
import { photoUrl } from '@/lib/device';
import type { Profile } from '@/lib/device';

type Props = { account?: Profile | null; size?: number; version?: number };

export default function Avatar({ account, size = 40, version = 0 }: Props) {
  return (
    <span
      className="grid shrink-0 place-items-center overflow-hidden rounded-full bg-accent-surface font-semibold text-accent"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
    >
      {account?.hasPhoto ? (
        <img src={photoUrl(version)} alt="" className="size-full object-cover" />
      ) : account ? (
        account.name.charAt(0).toUpperCase()
      ) : (
        <User size={size * 0.5} aria-hidden="true" />
      )}
    </span>
  );
}
