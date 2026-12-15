// k6 load test: dealers log in (dev password grant) and place orders through the gateway.
// Run with tests/load/run.ps1 (k6 runs in Docker, nothing is installed on Windows).
import http from 'k6/http';
import { check, sleep } from 'k6';
import encoding from 'k6/encoding';

const BASE = __ENV.BASE || 'http://host.docker.internal';
const VUS = Number(__ENV.VUS || 10);
const DEALERS = ['dealer1', 'dealer2'];
const TOKEN_URL = `${BASE}/auth/realms/distrohub/protocol/openid-connect/token`;

export const options = {
  stages: __ENV.SMOKE
    ? [{ duration: '20s', target: 1 }]
    : __ENV.QUICK
    ? [
        { duration: '15s', target: VUS },
        { duration: '75s', target: VUS },
        { duration: '10s', target: 0 },
      ]
    : [
        { duration: '30s', target: VUS },
        { duration: '2m30s', target: VUS },
        { duration: '30s', target: 0 },
      ],
  thresholds: { http_req_failed: ['rate<0.05'], http_req_duration: ['p(95)<1000'] },
};

// 409 = out of stock (the seed is small), expected; 429 = rate limited, counted as a failure
http.setResponseCallback(http.expectedStatuses(200, 201, 409));

function login(username) {
  const res = http.post(TOKEN_URL, { grant_type: 'password', client_id: 'distrohub-frontend', username, password: `dev-${username}-pw` });
  check(res, { 'login 200': (r) => r.status === 200 });
  const token = res.json('access_token');
  const claims = JSON.parse(encoding.b64decode(token.split('.')[1], 'rawurl', 's'));
  return { token, dealerId: claims.dealer_id, at: Date.now() };
}

let session; // per VU
let products;

export default function () {
  const name = DEALERS[(__VU - 1) % DEALERS.length];
  if (!session || Date.now() - session.at > 240000) session = login(name); // tokens last 300 s
  const params = { headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' } };

  if (!products) {
    products = http.get(`${BASE}/api/products`, params).json().map((p) => p.id);
  }
  const body = JSON.stringify({
    dealerId: session.dealerId,
    warehouseId: 1 + Math.floor(Math.random() * 3),
    items: [{ productId: products[Math.floor(Math.random() * products.length)], qty: 1 }],
  });
  const order = http.post(`${BASE}/api/orders`, body, params);
  check(order, { 'order 201 or 409': (r) => r.status === 201 || r.status === 409 });
  check(http.get(`${BASE}/api/orders`, params), { 'orders 200': (r) => r.status === 200 });
  check(http.get(`${BASE}/api/stock`, params), { 'stock 200': (r) => r.status === 200 });
  sleep(0.2);
}
