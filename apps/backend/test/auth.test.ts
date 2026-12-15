import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { serve, token } from './helpers.ts';

let url: string;
let close: () => Promise<void>;
const tokens: Record<string, string> = {};

before(async () => {
  ({ url, close } = await serve());
  for (const user of ['manager', 'dealer1', 'driver']) tokens[user] = await token(user);
});

after(() => close());

const get = (path: string, bearer?: string) =>
  fetch(`${url}${path}`, { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} });

const post = (path: string, bearer: string, body: unknown) =>
  fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
    body: JSON.stringify(body),
  });

test('no token, a garbage token or a tampered token gives 401', async () => {
  const [header, , signature] = tokens.dealer1!.split('.');
  const forged = [header, tokens.manager!.split('.')[1], signature].join('.');
  for (const bearer of [undefined, 'not-a-jwt', forged]) {
    assert.equal((await get('/orders', bearer)).status, 401);
  }
});

test('roles are enforced per endpoint', async () => {
  assert.equal((await get('/reports/stock-summary', tokens.dealer1)).status, 403);
  assert.equal((await get('/dealers', tokens.dealer1)).status, 403);
  assert.equal((await get('/reports/stock-summary', tokens.manager)).status, 200);
  assert.equal((await get('/orders', tokens.driver)).status, 403);
  assert.equal((await get('/products', tokens.driver)).status, 200);
  assert.equal((await post('/orders', tokens.manager!, {})).status, 403);
});

test('a dealer sees and places only their own orders', async () => {
  const item = { warehouseId: 1, items: [{ productId: 1, qty: 1 }] };
  assert.equal((await post('/orders', tokens.dealer1!, { dealerId: 2, ...item })).status, 403);
  // the seed has no orders, so place one; the list is read from the replica, which may lag
  assert.equal((await post('/orders', tokens.dealer1!, { dealerId: 1, ...item })).status, 201);
  let orders: { dealer_id: number }[] = [];
  for (let i = 0; i < 20 && !orders.length; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, 50));
    const res = await get('/orders', tokens.dealer1);
    assert.equal(res.status, 200);
    orders = (await res.json()) as typeof orders;
  }
  assert.ok(orders.length > 0, 'dealer 1 sees the order just placed');
  assert.deepEqual([...new Set(orders.map((o) => o.dealer_id))], [1]);
});
