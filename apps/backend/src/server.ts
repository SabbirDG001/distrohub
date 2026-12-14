import { app } from './app.ts';
import { read, write } from './db.ts';
import { disconnectEvents } from './events.ts';
import { redis } from './redis.ts';
import { ensureBucket } from './storage.ts';

ensureBucket().catch((err) => console.error('minio bucket:', err.message));
const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, (err) => {
  if (err) throw err;
  console.log(`backend listening on :${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => {
    redis.destroy();
    return Promise.all([write.end(), read.end(), disconnectEvents()]);
  }));
}
