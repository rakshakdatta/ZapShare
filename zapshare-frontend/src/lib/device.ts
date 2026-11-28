import { getBackendUrl } from './backend-url';
import type { FileInfo } from './transfer';

export const sessionChangeKey = 'zapshare.session-change';
const legacyProfileStorageKey = 'zapshare.profile-key';

export type Profile = { name: string; username: string; email: string | null; hasPhoto: boolean };
export type Direction = 'all' | 'sent' | 'received';
export type HistoryEntry = {
  id: string;
  direction: 'sent' | 'received';
  otherName: string;
  files: FileInfo[];
  completedAt: string;
};
export type HistoryPage = { items: HistoryEntry[]; nextOffset: number | null };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch(`${getBackendUrl()}${path}`, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { message?: string };
    throw new ApiError(response.status, error.message ?? 'ZapShare could not complete the request.');
  }
  return response.json() as Promise<T>;
}

function notifySessionChange() {
  try {
    window.localStorage.setItem(sessionChangeKey, String(Date.now()));
  } catch {
    // The current page can continue if other tabs cannot be notified.
  }
}

export function loadProfile() {
  return request<Profile>('/auth/session');
}

export async function updateAccount(name: string, username: string) {
  const profile = await request<Profile>('/auth/account', 'PATCH', { name, username });
  notifySessionChange();
  return profile;
}

export async function changePassword(currentPassword: string, newPassword: string) {
  await request('/auth/password', 'POST', { currentPassword, newPassword });
}

export function photoUrl(version: number) {
  return `${getBackendUrl()}/device/photo?v=${version}`;
}

export async function uploadPhoto(image: Blob) {
  const response = await fetch(`${getBackendUrl()}/device/photo`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': image.type },
    body: image,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { message?: string };
    throw new ApiError(response.status, error.message ?? 'Could not upload that photo.');
  }
}

export async function removePhoto() {
  await request('/device/photo', 'DELETE');
}

export function loadHistory(direction: Direction, search = '', offset = 0) {
  const query = new URLSearchParams({ direction, search, offset: String(offset) });
  return request<HistoryPage>(`/device/history?${query}`);
}

export async function logIn(identifier: string, password: string) {
  await request('/auth/login', 'POST', { identifier, password });
  notifySessionChange();
}

export async function signUp(username: string, email: string, password: string) {
  let legacy: string | undefined;
  try {
    const stored = window.localStorage.getItem(legacyProfileStorageKey);
    if (stored && /^[a-f0-9]{64}$/i.test(stored)) legacy = stored;
  } catch {
    // A new profile can still be created.
  }
  await request('/auth/signup', 'POST', { username, email, password, legacy });
  try {
    window.localStorage.removeItem(legacyProfileStorageKey);
  } catch {
    // The server has already saved the account.
  }
  notifySessionChange();
}

export async function logOut() {
  await request('/auth/logout', 'POST');
  notifySessionChange();
}
