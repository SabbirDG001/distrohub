import express, { type ErrorRequestHandler } from 'express';
import { read, write } from './db.ts';
import { metrics, register } from './metrics.ts';
import { HttpError, placeOrder } from './orders.ts';

export const app = express();
app.disable('x-powered-by');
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

// list and report endpoints: replica only
const list = (path: string, sql: string) =>
  app.get(path, async (_req, res) => {
    res.json((await read.query(sql)).rows);
  });

list('/products', 'SELECT id, model, category, price, image_key FROM products ORDER BY id');
list('/warehouses', 'SELECT id, name, city FROM warehouses ORDER BY id');
list('/dealers', 'SELECT id, name, city, phone FROM dealers ORDER BY id');
list(
  '/orders',
  `SELECT o.id, o.dealer_id, o.warehouse_id, o.status, o.total, o.created_at,
     (SELECT json_agg(json_build_object('productId', i.product_id, 'qty', i.qty, 'unitPrice', i.unit_price))
      FROM order_items i WHERE i.order_id = o.id) AS items
   FROM orders o ORDER BY o.id DESC LIMIT 100`,
);
list(
  '/reports/stock-summary',
  `SELECT w.id AS warehouse_id, w.name, sum(s.quantity)::int AS units, sum(s.reserved)::int AS reserved,
     sum(s.quantity - s.reserved)::int AS available
   FROM stock s JOIN warehouses w ON w.id = s.warehouse_id GROUP BY w.id ORDER BY w.id`,
);

app.get('/stock', async (req, res) => {
  const raw = req.query.warehouse_id;
  const id = raw === undefined ? null : Number(raw);
  if (id !== null && !(Number.isInteger(id) && id > 0 && id <= 2147483647)) {
    throw new HttpError(400, 'warehouse_id must be a positive integer');
  }
  const { rows } = await read.query(
    `SELECT warehouse_id, product_id, quantity, reserved, quantity - reserved AS available
     FROM stock WHERE $1::int IS NULL OR warehouse_id = $1 ORDER BY warehouse_id, product_id`,
    [id],
  );
  res.json(rows);
});

app.post('/orders', async (req, res) => {
  res.status(201).json(await placeOrder(req.body));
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
