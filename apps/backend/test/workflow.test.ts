// Order workflow: place, approve, dispatch. State is checked on the primary.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { write } from '../src/db.ts';
import { published, serve, token } from './helpers.ts';

let url: string;
let close: () => Promise<void>;
const auth: Record<string, string> = {};

before(async () => {
  ({ url, close } = await serve());
  for (const user of ['superadmin', 'manager', 'dealer1', 'driver']) auth[user] = `Bearer ${await token(user)}`;
});

after(() => close());

const call = (user: string, path: string, body?: unknown) =>
  fetch(`${url}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', authorization: auth[user] },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const stock = async () =>
  (await write.query('SELECT quantity, reserved FROM stock WHERE warehouse_id = 1 AND product_id = 1'))
    .rows[0] as { quantity: number; reserved: number };

test('dealer places, manager approves and dispatches; roles are enforced', async () => {
  await write.query('UPDATE stock SET quantity = reserved + 10 WHERE warehouse_id = 1 AND product_id = 1');
  const placed = await call('dealer1', '/orders', { dealerId: 1, warehouseId: 1, items: [{ productId: 1, qty: 2 }] });
  assert.equal(placed.status, 201);
  const { id } = await placed.json() as { id: number };

  assert.equal((await call('dealer1', `/orders/${id}/approve`, {})).status, 403);
  assert.equal((await call('manager', `/orders/${id}/dispatch`, {})).status, 409);
  assert.equal((await call('manager', `/orders/${id}/approve`, {})).status, 200);
  assert.equal((await call('manager', `/orders/${id}/approve`, {})).status, 409);
  assert.equal((await call('manager', '/orders/999999999/approve', {})).status, 404);

  const before = await stock();
  published.length = 0;
  const dispatched = await call('manager', `/orders/${id}/dispatch`, {});
  assert.equal(dispatched.status, 201);
  assert.equal(((await dispatched.json()) as { order_id: number }).order_id, id);
  assert.deepEqual(await stock(), { quantity: before.quantity - 2, reserved: before.reserved - 2 });
  assert.equal((await call('manager', `/orders/${id}/dispatch`, {})).status, 409);
  // only the successful dispatch published anything
  assert.deepEqual(published.map((p) => p.topic), ['shipment.dispatched', 'stock.updated', 'audit']);
  assert.equal(published[0].event.orderId, id);

  assert.equal((await call('driver', '/shipments')).status, 200);
  assert.equal((await call('driver', '/audit')).status, 403);
  assert.equal((await call('manager', '/audit')).status, 403);
  assert.equal((await call('superadmin', '/audit')).status, 200);
  const sales = await (await call('manager', '/reports/sales')).json() as unknown[];
  assert.equal(sales.length, 14);
  assert.equal((await call('dealer1', '/reports/sales')).status, 403);
});
