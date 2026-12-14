import { app } from './app.ts';
import { redis } from './redis.ts';

const port = Number(process.env.PORT ?? 4000);
const server = app.listen(port, (err) => {
  if (err) throw err;
  console.log(`gateway listening on :${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => redis.destroy()));
}
