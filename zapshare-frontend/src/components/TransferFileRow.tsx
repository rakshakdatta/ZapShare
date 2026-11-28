import { File, FileArchive, FileImage, FileText, Film, Music } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatBytes } from '@/lib/transfer';
import type { FileInfo } from '@/lib/transfer';

const types = [
  { pattern: /\.(mp4|mov|avi|mkv|webm)$/i, Icon: Film, color: 'bg-[#f5c4b3] text-[#4a1b0c]' },
  { pattern: /\.(jpg|jpeg|png|gif|webp|heic)$/i, Icon: FileImage, color: 'bg-[#9fe1cb] text-[#04342c]' },
  { pattern: /\.(mp3|wav|m4a|flac|ogg)$/i, Icon: Music, color: 'bg-[#cecbf6] text-[#26215c]' },
  { pattern: /\.(zip|rar|7z|tar|gz|apk)$/i, Icon: FileArchive, color: 'bg-[#fac775] text-[#412402]' },
  { pattern: /\.(pdf|txt|md|docx?|rtf|xlsx?|pptx?)$/i, Icon: FileText, color: 'bg-[#b5d4f4] text-[#042c53]' },
];

export function FileIcon({ name }: { name: string }) {
  const { Icon, color } = types.find(({ pattern }) => pattern.test(name))
    ?? { Icon: File, color: 'bg-accent-surface text-accent' };
  return (
    <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${color}`}>
      <Icon size={19} aria-hidden="true" />
    </span>
  );
}

type Props = { file: FileInfo; detail?: string; children?: ReactNode };

export default function TransferFileRow({ file, detail, children }: Props) {
  return (
    <li className="flex min-w-0 items-center gap-3 py-2.5 text-sm">
      <FileIcon name={file.name} />
      <div className="min-w-0 flex-1">
        <p className="leading-snug wrap-anywhere">{file.name}</p>
        <p className="mt-0.5 text-xs text-muted">{formatBytes(file.size)}{detail && ` · ${detail}`}</p>
      </div>
      {children}
    </li>
  );
}
