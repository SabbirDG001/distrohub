import { createClient } from 'redis';
import { cacheRequests } from './metrics.ts';

if (!process.env.REDIS_URL) throw new Error('REDIS_URL is not set');
// no offline queue: while Redis is down commands fail at once instead of hanging the request
export const redis = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true });
redis.on('error', (err) => console.error('redis:', err.message));
/** Resolves on the first connection. The app does not wait for it; tests do. */
export const connected = redis.connect().catch(() => {});

const TTL_SECONDS = 30;

/** Read-through cache. Redis being down is only a miss: the database still answers. */
export async function cached(key: string, load: () => Promise<unknown>) {
  const found = await redis.get(key).catch(() => null);
  cacheRequests.inc({ result: found === null ? 'miss' : 'hit' });
  if (found !== null) return { value: JSON.parse(found) as unknown, hit: true };
  const value = await load();
  await redis.set(key, JSON.stringify(value), { expiration: { type: 'EX', value: TTL_SECONDS } }).catch(() => {});
  return { value, hit: false };
}

export const stockKeys = {
  summary: 'cache:stock-summary',
  list: (warehouseId: number | null) => `cache:stock:${warehouseId === null ? 'all' : `w:${warehouseId}`}`,
};

/** Call after committing any change to a warehouse's stock. */
export async function invalidateStock(warehouseId: number) {
  await redis
    .del([stockKeys.summary, stockKeys.list(null), stockKeys.list(warehouseId)])
    .catch((err) => console.error('cache invalidation failed, stale until TTL:', err.message));
}
