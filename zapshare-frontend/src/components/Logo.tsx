import { Zap } from 'lucide-react';

export default function Logo({ large = false }: { large?: boolean }) {
  return (
    <span className={`flex items-center gap-2.5 font-bold tracking-tight ${large ? 'text-2xl' : ''}`}>
      <span className={`grid place-items-center rounded-lg bg-accent-surface text-accent ${large ? 'size-13' : 'size-9'}`}>
        <Zap size={large ? 28 : 18} aria-hidden="true" />
      </span>
      ZapShare
    </span>
  );
}
