import { TOPICS } from '@distrohub/shared';
import express, { type ErrorRequestHandler, type Response } from 'express';
import { allow, auth, dealerScope, type User } from './auth.ts';
import { read, write } from './db.ts';
import { audit, publish } from './events.ts';
import { metrics, register } from './metrics.ts';
import { approveOrder, dispatchOrder, HttpError, placeOrder } from './orders.ts';
import { cached, stockKeys } from './redis.ts';
import { requestLog } from './request-log.ts';
import { createUpload, downloadUrl, recordUpload } from './storage.ts';

export const app = express();
app.disable('x-powered-by');
app.use(requestLog);
app.use(metrics);
app.use(express.json());

app.get('/health', async (_req, res) => {
  const [primary, replica] = await Promise.all(
    [write, read].map((p) => p.query('SELECT 1').then(() => 'ok', () => 'down')),
  );
  res.status(primary === 'ok' && replica === 'ok' ? 200 : 503).json({ primary, replica });
});

app.get('/metrics', async (_req, res) => {
  res.type(register.contentType).send(await register.metrics());
});

// everything below needs a valid token
app.use(auth);

const staff = ['super_admin', 'warehouse_manager'];
const anyRole = [...staff, 'dealer', 'delivery'];

// list and report endpoints: replica only
const list = (path: string, roles: string[], sql: string) =>
  app.get(path, allow(...roles), async (_req, res) => {
    res.json((await read.query(sql)).rows);
  });

app.get('/products', allow(...anyRole), async (_req, res) => {
  const { rows } = await read.query('SELECT id, model, category, price, image_key FROM products ORDER BY id');
  res.json(await Promise.all(rows.map(async (p) => ({ ...p, image_url: p.image_key && (await downloadUrl(p.image_key)) }))));
});
list('/warehouses', anyRole, 'SELECT id, name, city FROM warehouses ORDER BY id');
list('/dealers', staff, 'SELECT id, name, city, phone FROM dealers ORDER BY id');
list(
  '/shipments',
  [...staff, 'delivery'],
  `SELECT s.id, s.order_id, s.carrier, s.tracking_no, s.status, s.dispatched_at,
     d.name AS dealer, d.city AS dealer_city, w.name AS warehouse
   FROM shipments s JOIN orders o ON o.id = s.order_id
   JOIN dealers d ON d.id = o.dealer_id JOIN warehouses w ON w.id = o.warehouse_id
   ORDER BY s.id DESC LIMIT 100`,
);
list('/audit', ['super_admin'], 'SELECT id, actor, action, entity, entity_id, data, created_at FROM audit_log ORDER BY id DESC LIMIT 100');
// days are database (UTC) days
list(
  '/reports/sales',
  staff,
  `SELECT to_char(d, 'YYYY-MM-DD') AS day, count(o.id)::int AS orders, coalesce(sum(o.total), 0) AS total
   FROM generate_series(current_date - 13, current_date, interval '1 day') d
   LEFT JOIN orders o ON o.created_at >= d AND o.created_at < d + interval '1 day' AND o.status <> 'cancelled'
   GROUP BY d ORDER BY d`,
);
// stock reads are cached briefly and cleared when stock changes (see redis.ts)
const sendCached = async (res: Response, key: string, sql: string, params: unknown[] = []) => {
  const { value, hit } = await cached(key, async () => (await read.query(sql, params)).rows);
  res.set('X-Cache', hit ? 'HIT' : 'MISS').json(value);
};

app.get('/reports/stock-summary', allow(...staff), async (_req, res) => {
  await sendCached(
    res,
    stockKeys.summary,
    `SELECT w.id AS warehouse_id, w.name, sum(s.quantity)::int AS units, sum(s.reserved)::int AS reserved,
     sum(s.quantity - s.reserved)::int AS available
   FROM stock s JOIN warehouses w ON w.id = s.warehouse_id GROUP BY w.id ORDER BY w.id`,
  );
});

app.get('/orders', allow(...staff, 'dealer'), async (_req, res) => {
  const { rows } = await read.query(
    `SELECT o.id, o.dealer_id, o.warehouse_id, o.status, o.total, o.created_at,
       (SELECT json_agg(json_build_object('productId', i.product_id, 'qty', i.qty, 'unitPrice', i.unit_price))
        FROM order_items i WHERE i.order_id = o.id) AS items
     FROM orders o WHERE $1::int IS NULL OR o.dealer_id = $1 ORDER BY o.id DESC LIMIT 100`,
    [dealerScope(res.locals.user as User)],
  );
  res.json(rows);
});

app.get('/stock', allow(...staff, 'dealer'), async (req, res) => {
  const raw = req.query.warehouse_id;
  const id = raw === undefined ? null : Number(raw);
  if (id !== null && !(Number.isInteger(id) && id > 0 && id <= 2147483647)) {
    throw new HttpError(400, 'warehouse_id must be a positive integer');
  }
  await sendCached(
    res,
    stockKeys.list(id),
    `SELECT warehouse_id, product_id, quantity, reserved, quantity - reserved AS available
     FROM stock WHERE $1::int IS NULL OR warehouse_id = $1 ORDER BY warehouse_id, product_id`,
    [id],
  );
});

app.post('/orders', allow('super_admin', 'dealer'), async (req, res) => {
  const user: User = res.locals.user;
  if (!user.roles.includes('super_admin') && (user.dealerId === null || req.body?.dealerId !== user.dealerId)) {
    throw new HttpError(403, 'dealers can only order for themselves');
  }
  res.status(201).json(await placeOrder(req.body, user.username));
});

app.post('/orders/:id/approve', allow(...staff), async (req, res) => {
  res.json(await approveOrder(req.params.id, (res.locals.user as User).username));
});

app.post('/orders/:id/dispatch', allow(...staff), async (req, res) => {
  res.status(201).json(await dispatchOrder(req.params.id, req.body?.carrier, (res.locals.user as User).username));
});

// files go browser -> MinIO with a presigned URL; these calls only hand one out and record the result
app.post('/uploads', allow(...staff), async (req, res) => {
  res.status(201).json(await createUpload(req.body?.kind, req.body?.contentType));
});

app.post('/products/:id/image', allow(...staff), async (req, res) => {
  const id = Number(req.params.id);
  const found = Number.isInteger(id) && id > 0 && id <= 2147483647
    && (await write.query('SELECT 1 FROM products WHERE id = $1', [id])).rowCount;
  if (!found) throw new HttpError(404, 'product not found');
  const file = await recordUpload('product-image', req.body?.key);
  await write.query('UPDATE products SET image_key = $2 WHERE id = $1', [id, file.key]);
  await audit((res.locals.user as User).username, 'product.image', 'product', id, file);
  res.json({ id, image_key: file.key, image_url: await downloadUrl(file.key) });
});

app.post('/imports', allow(...staff), async (req, res) => {
  const file = await recordUpload('csv', req.body?.key);
  const { username } = res.locals.user as User;
  await publish(TOPICS.importRequested, file.key, { key: file.key, requestedBy: username });
  await audit(username, 'import.requested', 'file', 0, file);
  res.status(202).json({ key: file.key, status: 'queued' });
});

app.use((_req, res) => {
  res.status(404).json({ error: 'not found' });
});

app.use(((err, _req, res, _next) => {
  // body-parser errors (bad JSON, too large) carry their own 4xx status
  const status: number = err.status ?? 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'internal error' : err.message });
}) as ErrorRequestHandler);
