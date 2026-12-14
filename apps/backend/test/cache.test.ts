import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { write } from '../src/db.ts';
import { redis, stockKeys } from '../src/redis.ts';
import { serve, token } from './helpers.ts';

let url: string;
let close: () => Promise<void>;
let authorization: string;

before(async () => {
  ({ url, close } = await serve());
  authorization = `Bearer ${await token('superadmin')}`;
  await redis.del([stockKeys.summary, stockKeys.list(null), stockKeys.list(1), stockKeys.list(2)]);
});

after(() => close());

const cacheState = async (path: string) => {
  const res = await fetch(`${url}${path}`, { headers: { authorization } });
  assert.equal(res.status, 200);
  await res.arrayBuffer();
  return res.headers.get('x-cache');
};

const paths = ['/reports/stock-summary', '/stock', '/stock?warehouse_id=1', '/stock?warehouse_id=2'];

test('stock reads miss once, then hit', async () => {
  for (const path of paths) {
    assert.equal(await cacheState(path), 'MISS', path);
    assert.equal(await cacheState(path), 'HIT', path);
  }
});

test('an order clears the keys for its warehouse only', async () => {
  for (const path of paths) await cacheState(path);
  await write.query('UPDATE stock SET quantity = reserved + 5 WHERE warehouse_id = 1 AND product_id = 1');
  const res = await fetch(`${url}/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization },
    body: JSON.stringify({ dealerId: 1, warehouseId: 1, items: [{ productId: 1, qty: 1 }] }),
  });
  assert.equal(res.status, 201);
  assert.equal(await cacheState('/reports/stock-summary'), 'MISS');
  assert.equal(await cacheState('/stock'), 'MISS');
  assert.equal(await cacheState('/stock?warehouse_id=1'), 'MISS');
  assert.equal(await cacheState('/stock?warehouse_id=2'), 'HIT');
});
