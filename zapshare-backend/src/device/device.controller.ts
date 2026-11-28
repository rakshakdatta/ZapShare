import { raw, Router } from 'express';
import type { AuthService } from '../auth/auth.service';
import { HttpError, jsonObject } from '../http';
import type { DeviceService } from './device.service';

export function createDeviceRouter(
  service: DeviceService,
  auth: AuthService,
  renamed?: (id: string, name: string) => void,
) {
  const router = Router();
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/profile', async (request, response) => {
    const { profile } = await auth.requireSession(request.headers.cookie);
    response.json({ name: profile.name });
  });
  router.patch('/profile', async (request, response) => {
    const {
      profile: { id },
    } = await auth.requireSession(request.headers.cookie);
    const { name } = await service.rename(id, jsonObject(request.body).name);
    renamed?.(id, name);
    response.json({ name });
  });
  router.get('/photo', async (request, response) => {
    const { profile } = await auth.requireSession(request.headers.cookie);
    const photo = await auth.photo(profile.id);
    if (!photo) throw new HttpError(404, 'No profile photo.');
    response
      .set('X-Content-Type-Options', 'nosniff')
      .type(photo.mime)
      .send(photo.data);
  });
  router.put(
    '/photo',
    raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '1mb' }),
    async (request, response) => {
      const { profile } = await auth.requireSession(request.headers.cookie);
      await auth.savePhoto(profile.id, request.body);
      response.json({ saved: true });
    },
  );
  router.delete('/photo', async (request, response) => {
    const { profile } = await auth.requireSession(request.headers.cookie);
    await auth.removePhoto(profile.id);
    response.json({ removed: true });
  });
  router.get('/history', async (request, response) => {
    const {
      profile: { id },
    } = await auth.requireSession(request.headers.cookie);
    const { direction, offset = '0', search = '' } = request.query;
    if (
      direction !== 'all' &&
      direction !== 'sent' &&
      direction !== 'received'
    ) {
      throw new HttpError(400, 'Choose all, sent, or received history.');
    }
    if (typeof search !== 'string' || search.length > 100) {
      throw new HttpError(400, 'Search must be 100 characters or fewer.');
    }
    if (
      typeof offset !== 'string' ||
      !/^\d+$/.test(offset) ||
      !Number.isSafeInteger(Number(offset))
    ) {
      throw new HttpError(400, 'Invalid history offset.');
    }
    response.json(
      await service.history(id, direction, Number(offset), search.trim()),
    );
  });
  return router;
}
