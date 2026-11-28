import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { LessThanOrEqual, MoreThan, Not, QueryFailedError } from 'typeorm';
import type { DataSource } from 'typeorm';
import { DeviceProfile } from '../device/device.entity';
import { HttpError, requiredText } from '../http';
import { Account } from './account.entity';
import { ProfilePhoto } from './photo.entity';
import { AccountSession } from './session.entity';

export const sessionCookie = 'zapshare_session';
export const sessionDuration = 7 * 24 * 60 * 60 * 1000;
export const signInRequired = 'Sign in to ZapShare.';

const tokenPattern = /^[a-f0-9]{64}$/i;
const dummySalt = Buffer.alloc(16);
const dummyHash = Buffer.alloc(64);

function tokenHash(token: string) {
  return createHash('sha256').update(Buffer.from(token, 'hex')).digest('hex');
}

function derivePassword(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
}

function passwordValue(value: unknown) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) {
    throw new HttpError(400, 'Password must be between 8 and 128 characters.');
  }
  return value;
}

function usernameValue(value: unknown) {
  const username = requiredText(value, 'Username').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username)) {
    throw new HttpError(
      400,
      'Use 3–32 letters, numbers, periods, hyphens, or underscores for the username.',
    );
  }
  return username;
}

function isDuplicate(error: unknown) {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string }).code === '23505'
  );
}

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await derivePassword(password, salt);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

async function passwordMatches(password: string, stored?: string) {
  const [salt, hash] = stored?.split(':') ?? [];
  const previous = hash ? Buffer.from(hash, 'hex') : dummyHash;
  // Hash even without an account, so timing does not reveal which names exist.
  const candidate = await derivePassword(
    password,
    salt ? Buffer.from(salt, 'hex') : dummySalt,
  );
  return (
    previous.length === candidate.length &&
    timingSafeEqual(previous, candidate) &&
    Boolean(stored)
  );
}

// The file's first bytes show its real type, whatever the request claims.
function imageType(data: Buffer) {
  if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a')
    return 'image/png';
  if (data.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (
    data.toString('latin1', 0, 4) === 'RIFF' &&
    data.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'image/webp';
}

export function readSessionToken(cookie?: string) {
  return new RegExp(
    `(?:^|;\\s*)${sessionCookie}=([a-f0-9]{64})(?:;|$)`,
    'i',
  ).exec(cookie ?? '')?.[1];
}

export type SignedInProfile = {
  id: string;
  name: string;
  username: string;
  email: string | null;
  hasPhoto: boolean;
};

export class AuthService {
  constructor(private readonly source: DataSource) {}

  async signup(input: Record<string, unknown>) {
    const username = usernameValue(input.username);
    const email =
      input.email === undefined || input.email === ''
        ? null
        : requiredText(input.email, 'Email').trim().toLowerCase();
    if (
      email &&
      (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    ) {
      throw new HttpError(400, 'Enter a valid email address.');
    }
    const passwordHash = await hashPassword(passwordValue(input.password));
    try {
      return await this.source.transaction(async (manager) => {
        const legacy =
          typeof input.legacy === 'string' && tokenPattern.test(input.legacy)
            ? await manager.findOneBy(DeviceProfile, {
                id: tokenHash(input.legacy),
              })
            : null;
        const profile = legacy ?? { id: randomUUID(), name: username };
        if (!legacy) await manager.insert(DeviceProfile, profile);
        await manager.insert(Account, {
          profileId: profile.id,
          username,
          email,
          passwordHash,
        });
        return profile.id;
      });
    } catch (error) {
      if (isDuplicate(error)) {
        throw new HttpError(
          409,
          'That username, email, or former profile already has an account.',
        );
      }
      throw error;
    }
  }

  async login(input: Record<string, unknown>) {
    const identifier = requiredText(input.identifier, 'Email or username')
      .trim()
      .toLowerCase();
    if (identifier.length > 254)
      throw new HttpError(401, 'Email, username, or password is incorrect.');
    const password =
      typeof input.password === 'string' && input.password.length <= 128
        ? input.password
        : '';
    const account = await this.source
      .getRepository(Account)
      .findOneBy(
        identifier.includes('@')
          ? { email: identifier }
          : { username: identifier },
      );
    if (!(await passwordMatches(password, account?.passwordHash)) || !account) {
      throw new HttpError(401, 'Email, username, or password is incorrect.');
    }
    return account.profileId;
  }

  async issue(profileId: string) {
    const token = randomBytes(32).toString('hex');
    const sessions = this.source.getRepository(AccountSession);
    await sessions.delete({ expiresAt: LessThanOrEqual(new Date()) });
    await sessions.insert({
      id: tokenHash(token),
      profileId,
      expiresAt: new Date(Date.now() + sessionDuration),
    });
    return token;
  }

  async session(cookie?: string) {
    const token = readSessionToken(cookie);
    if (!token) return null;
    const session = await this.source.getRepository(AccountSession).findOneBy({
      id: tokenHash(token),
      expiresAt: MoreThan(new Date()),
    });
    if (!session) return null;
    const profile = await this.source
      .getRepository(DeviceProfile)
      .findOneBy({ id: session.profileId });
    return profile ? { session, profile } : null;
  }

  async requireSession(cookie?: string) {
    const active = await this.session(cookie);
    if (!active) throw new HttpError(401, signInRequired);
    return active;
  }

  async account(profile: DeviceProfile): Promise<SignedInProfile> {
    const { username, email } = await this.source
      .getRepository(Account)
      .findOneByOrFail({ profileId: profile.id });
    const hasPhoto = await this.source
      .getRepository(ProfilePhoto)
      .existsBy({ profileId: profile.id });
    return { ...profile, username, email, hasPhoto };
  }

  async updateAccount(profileId: string, input: Record<string, unknown>) {
    const name = requiredText(input.name, 'Display name').trim();
    if (name.length > 80) {
      throw new HttpError(400, 'Display name must be 80 characters or fewer.');
    }
    const username = usernameValue(input.username);
    try {
      await this.source.transaction(async (manager) => {
        await manager.update(Account, { profileId }, { username });
        await manager.update(DeviceProfile, { id: profileId }, { name });
      });
    } catch (error) {
      if (isDuplicate(error))
        throw new HttpError(409, 'That username is already taken.');
      throw error;
    }
    return this.account({ id: profileId, name });
  }

  // Returns the other sessions it ended, so their live connections can be closed.
  async changePassword(
    profileId: string,
    sessionId: string,
    input: Record<string, unknown>,
  ) {
    const accounts = this.source.getRepository(Account);
    const account = await accounts.findOneByOrFail({ profileId });
    const current =
      typeof input.currentPassword === 'string' &&
      input.currentPassword.length <= 128
        ? input.currentPassword
        : '';
    if (!(await passwordMatches(current, account.passwordHash))) {
      throw new HttpError(403, 'Your current password is incorrect.');
    }
    const passwordHash = await hashPassword(passwordValue(input.newPassword));
    await accounts.update({ profileId }, { passwordHash });
    const sessions = this.source.getRepository(AccountSession);
    const others = await sessions.findBy({ profileId, id: Not(sessionId) });
    await sessions.delete({ profileId, id: Not(sessionId) });
    return others.map(({ id }) => id);
  }

  async savePhoto(profileId: string, data: unknown) {
    const mime = Buffer.isBuffer(data) ? imageType(data) : undefined;
    if (!mime) throw new HttpError(400, 'Choose a PNG, JPEG, or WebP image.');
    await this.source
      .getRepository(ProfilePhoto)
      .upsert({ profileId, mime, data: data as Buffer }, ['profileId']);
  }

  photo(profileId: string) {
    return this.source.getRepository(ProfilePhoto).findOneBy({ profileId });
  }

  async removePhoto(profileId: string) {
    await this.source.getRepository(ProfilePhoto).delete({ profileId });
  }

  async revoke(cookie?: string) {
    const token = readSessionToken(cookie);
    if (!token) return;
    const id = tokenHash(token);
    await this.source.getRepository(AccountSession).delete(id);
    return id;
  }
}
