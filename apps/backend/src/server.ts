import { app } from './app.ts';
import { read, write } from './db.ts';
import { redis } from './redis.ts';

const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, (err) => {
  if (err) throw err;
  console.log(`backend listening on :${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => {
    redis.destroy();
    return Promise.all([write.end(), read.end()]);
  }));
}
