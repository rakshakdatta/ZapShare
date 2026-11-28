export type DeviceKind = 'phone' | 'computer';

export type Peer = {
  name: string;
  // The six-digit code other devices use to connect.
  code: string;
  kind: DeviceKind;
  // The account's profile id, or a temporary id for a guest.
  deviceId: string;
  // Guests share files but have no history.
  guest: boolean;
};

export type FileInfo = { name: string; size: number };

export type Reply = { ok: true } | { ok: false; error: string };

export const maxNameLength = 80;

export function deviceName(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  // eslint-disable-next-line no-control-regex -- Names must be printable.
  const name = value.replace(/[\x00-\x1f\x7f]/g, '').trim();
  return name && name.length <= maxNameLength ? name : undefined;
}

export function deviceKind(userAgent: string | undefined): DeviceKind {
  return /android|iphone|ipad|mobile/i.test(userAgent ?? '')
    ? 'phone'
    : 'computer';
}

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
