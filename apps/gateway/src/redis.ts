import { createClient } from 'redis';

if (!process.env.REDIS_URL) throw new Error('REDIS_URL is not set');
// no offline queue: while Redis is down commands fail at once instead of hanging the request
export const redis = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true });
redis.on('error', (err) => console.error('redis:', err.message));
/** Resolves on the first connection. The app does not wait for it; tests do. */
export const connected = redis.connect().catch(() => {});
