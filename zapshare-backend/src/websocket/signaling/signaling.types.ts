export type Peer = {
  name: string;
  role: 'sender' | 'receiver';
  code?: string;
  deviceId?: string;
};

export type FileInfo = { name: string; size: number };

export type Reply = { ok: true } | { ok: false; error: string };

export function hasFiles(value: unknown): value is FileInfo[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 1000 &&
    value.every(
      (file: FileInfo | null) =>
        file &&
        typeof file.name === 'string' &&
        file.name.length > 0 &&
        file.name.length <= 255 &&
        file.name !== '.' &&
        file.name !== '..' &&
        // eslint-disable-next-line no-control-regex -- Control characters are invalid in file names.
        !/[\\/\x00-\x1f]/.test(file.name) &&
        Number.isSafeInteger(file.size) &&
        file.size >= 0,
    )
  );
}
