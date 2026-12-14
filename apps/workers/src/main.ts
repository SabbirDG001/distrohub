import { TOPICS } from '@distrohub/shared';
import { auditLog } from './audit.ts';
import { csvImport } from './csv-import.ts';
import { db } from './db.ts';
import { invoice } from './invoice.ts';
import { ensureTopics, groups, producer, runConsumer } from './kafka.ts';
import { lowStock } from './low-stock.ts';
import { httpServer } from './metrics.ts';
import { ensureBucket } from './storage.ts';

const workers = {
  invoice: { topics: [TOPICS.orderPlaced, TOPICS.shipmentDispatched], handle: invoice },
  'low-stock': { topics: [TOPICS.stockLow], handle: lowStock },
  'csv-import': { topics: [TOPICS.importRequested], handle: csvImport },
  audit: { topics: [TOPICS.audit], handle: auditLog },
};

// WORKERS picks which consumers this process runs, so they can be deployed apart later
const names = (process.env.WORKERS ?? Object.keys(workers).join(',')).split(',').map((n) => n.trim()).filter(Boolean);
const unknown = names.filter((n) => !Object.hasOwn(workers, n));
if (unknown.length) throw new Error(`unknown WORKERS: ${unknown.join(', ')}`);

const server = httpServer(async () => ({
  db: await db.query('SELECT 1').then(() => 'ok', () => 'down'),
  ...groups,
}));
const port = Number(process.env.PORT ?? 3100);
server.listen(port, () => console.log(`workers health and metrics on :${port}`));

await ensureBucket();
await ensureTopics();
await producer.connect();
const consumers: Awaited<ReturnType<typeof runConsumer>>[] = [];
for (const name of names) {
  const { topics, handle } = workers[name as keyof typeof workers];
  consumers.push(await runConsumer(name, topics, handle));
  console.log(`consumer ${name} running on ${topics.join(', ')}`);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    server.close();
    await Promise.all(consumers.map((c) => c.disconnect()));
    await Promise.all([producer.disconnect(), db.end()]);
  });
}
