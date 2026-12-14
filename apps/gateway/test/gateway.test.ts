// Needs Redis and Keycloak from the compose stack. The backend is a stub that echoes the request ID.
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

const stub = createServer((req, res) => res.end(JSON.stringify({ reqId: req.headers['x-request-id'] })));
process.env.BACKEND_URL = await listen(stub);
process.env.RATE_LIMIT = '5';
const { app } = await import('../src/app.ts');
const { connected, redis } = await import('../src/redis.ts');

const gateway = createServer(app);
let url: string;
let authorization: string;

before(async () => {
  await connected;
  url = await listen(gateway);
  const res = await fetch(`${process.env.KEYCLOAK_ISSUER}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'password', client_id: 'distrohub-frontend', username: 'dealer1', password: 'dev-dealer1-pw' }),
  });
  assert.equal(res.status, 200);
  authorization = `Bearer ${((await res.json()) as { access_token: string }).access_token}`;
});

after(() => {
  gateway.close();
  stub.close();
  redis.destroy();
});

test('health and no-token requests', async () => {
  assert.equal((await fetch(`${url}/health`)).status, 200);
  assert.equal((await fetch(`${url}/orders`)).status, 401);
  assert.equal((await fetch(`${url}/orders`, { headers: { authorization: 'Bearer junk' } })).status, 401);
});

test('CORS: the preflight needs no token and only the panel origin is allowed', async () => {
  const preflight = (origin: string) => fetch(`${url}/orders`, { method: 'OPTIONS', headers: { origin } });
  const ok = await preflight('http://localhost:5173');
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal((await preflight('http://evil.example')).headers.get('access-control-allow-origin'), null);
});

test('request ID reaches the backend; the request over the limit gets 429', async () => {
  // start inside one rate-limit window
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 5_000) await new Promise((resolve) => setTimeout(resolve, left));
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(keys);

  const call = (headers: Record<string, string> = {}) => fetch(`${url}/orders`, { headers: { authorization, ...headers } });

  const given = await call({ 'x-request-id': 'test-123' });
  assert.equal(given.headers.get('x-request-id'), 'test-123');
  assert.deepEqual(await given.json(), { reqId: 'test-123' });

  const generated = await call();
  const id = generated.headers.get('x-request-id');
  assert.match(id!, /^[0-9a-f-]{36}$/);
  assert.deepEqual(await generated.json(), { reqId: id });

  for (let i = 3; i <= 5; i++) assert.equal((await call()).status, 200, `request ${i}`);
  const over = await call();
  assert.equal(over.status, 429);
  assert.ok(Number(over.headers.get('retry-after')) > 0);
  assert.match(await (await fetch(`${url}/metrics`)).text(), /status_code="429"/);
});
