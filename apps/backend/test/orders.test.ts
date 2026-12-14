// Needs the compose stack up, then `npm run migrate` and `npm run seed`.
// State is checked on the primary so replica lag cannot make these flaky.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { app } from '../src/app.ts';
import { read, write } from '../src/db.ts';

let url: string;
let server: ReturnType<typeof app.listen>;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await Promise.all([write.end(), read.end()]);
});

const order = (body: unknown) =>
  fetch(`${url}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const stock = async (warehouseId: number, productId: number) =>
  (await write.query('SELECT quantity, reserved FROM stock WHERE warehouse_id = $1 AND product_id = $2', [warehouseId, productId]))
    .rows[0] as { quantity: number; reserved: number };

const orderCount = async () => (await write.query('SELECT count(*)::int AS n FROM orders')).rows[0].n as number;

// Tests run against seeded data: free up a row so every run starts with stock available.
const restock = (warehouseId: number, productId: number, available: number) =>
  write.query('UPDATE stock SET quantity = reserved + $3 WHERE warehouse_id = $1 AND product_id = $2', [
    warehouseId,
    productId,
    available,
  ]);

test('placing an order reserves stock and writes order and audit rows', async () => {
  await restock(1, 1, 10);
  const beforeStock = await stock(1, 1);
  const res = await order({ dealerId: 1, warehouseId: 1, items: [{ productId: 1, qty: 3 }] });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.status, 'placed');
  assert.equal(body.total, '73500.00');
  assert.deepEqual(await stock(1, 1), { quantity: beforeStock.quantity, reserved: beforeStock.reserved + 3 });
  const audit = await write.query(`SELECT 1 FROM audit_log WHERE action = 'order.placed' AND entity_id = $1`, [body.id]);
  assert.equal(audit.rowCount, 1);
});

test('ordering more than available returns 409 and changes nothing', async () => {
  await restock(1, 2, 5);
  await restock(1, 3, 5);
  const [first, second, orders] = [await stock(1, 2), await stock(1, 3), await orderCount()];
  // the first item fits, the second does not: the whole order must roll back
  const res = await order({ dealerId: 1, warehouseId: 1, items: [{ productId: 2, qty: 1 }, { productId: 3, qty: 6 }] });
  assert.equal(res.status, 409);
  assert.deepEqual(await stock(1, 2), first);
  assert.deepEqual(await stock(1, 3), second);
  assert.equal(await orderCount(), orders);
});

test('bad input returns 400', async () => {
  const item = { productId: 1, qty: 1 };
  for (const body of [
    {},
    { dealerId: 1, warehouseId: 1, items: [] },
    { dealerId: 1, warehouseId: 1, items: [{ productId: 1, qty: 0 }] },
    { dealerId: 1, warehouseId: 1, items: [{ productId: 1, qty: 1.5 }] },
    { dealerId: 1, warehouseId: 1, items: [item, item] },
    { dealerId: 9999, warehouseId: 1, items: [item] },
    { dealerId: 1, warehouseId: 9999, items: [item] },
  ]) {
    assert.equal((await order(body)).status, 400, JSON.stringify(body));
  }
});

test('two concurrent orders for the last units: exactly one succeeds', async () => {
  await restock(2, 4, 3);
  const body = { dealerId: 2, warehouseId: 2, items: [{ productId: 4, qty: 3 }] };
  const statuses = (await Promise.all([order(body), order(body)])).map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 409]);
  const row = await stock(2, 4);
  assert.equal(row.quantity - row.reserved, 0);
});
