// Upload flow against the real MinIO: ask for a URL, PUT the bytes, confirm, download.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { write } from '../src/db.ts';
import { ensureBucket } from '../src/storage.ts';
import { published, serve, token } from './helpers.ts';

let url: string;
let close: () => Promise<void>;
const auth: Record<string, string> = {};

before(async () => {
  ({ url, close } = await serve());
  await ensureBucket();
  for (const user of ['manager', 'dealer1']) auth[user] = `Bearer ${await token(user)}`;
});

after(() => close());

const post = (user: string, path: string, body: unknown) =>
  fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: auth[user] },
    body: JSON.stringify(body),
  });

async function upload(kind: string, contentType: string, bytes: Buffer<ArrayBuffer>) {
  const res = await post('manager', '/uploads', { kind, contentType });
  assert.equal(res.status, 201);
  const { key, url: putUrl } = (await res.json()) as { key: string; url: string };
  const put = await fetch(putUrl, { method: 'PUT', headers: { 'content-type': contentType }, body: bytes });
  assert.equal(put.status, 200);
  return key;
}

// 1x1 transparent PNG
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test('a product image goes to MinIO; the database keeps only key, size and type', async () => {
  const key = await upload('product-image', 'image/png', png);
  published.length = 0;
  const res = await post('manager', '/products/1/image', { key });
  assert.equal(res.status, 200);
  const { image_url } = (await res.json()) as { image_url: string };

  const { rows } = await write.query('SELECT key, size::int, content_type FROM files WHERE key = $1', [key]);
  assert.deepEqual(rows[0], { key, size: png.length, content_type: 'image/png' });
  assert.equal((await write.query('SELECT image_key FROM products WHERE id = 1')).rows[0].image_key, key);
  assert.equal(published[0].event.action, 'product.image');

  const image = await fetch(image_url);
  assert.equal(image.status, 200);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
});

test('a CSV upload is queued for the import worker', async () => {
  const key = await upload('csv', 'text/csv', Buffer.from('model,category,price\n'));
  published.length = 0;
  assert.equal((await post('manager', '/imports', { key })).status, 202);
  assert.deepEqual(published.map((p) => p.topic), ['import.requested', 'audit']);
  assert.equal(published[0].event.key, key);
});

test('uploads are staff only and are checked', async () => {
  assert.equal((await post('dealer1', '/uploads', { kind: 'csv', contentType: 'text/csv' })).status, 403);
  assert.equal((await post('manager', '/uploads', { kind: 'product-image', contentType: 'text/html' })).status, 400);
  assert.equal((await post('manager', '/uploads', { kind: 'other', contentType: 'text/csv' })).status, 400);
  // a csv key cannot become a product image, and a key nothing was put under is refused
  const csv = await upload('csv', 'text/csv', Buffer.from('a'));
  assert.equal((await post('manager', '/products/1/image', { key: csv })).status, 400);
  const missing = 'products/00000000-0000-0000-0000-000000000000.png';
  assert.equal((await post('manager', '/products/1/image', { key: missing })).status, 400);
  assert.equal((await post('manager', '/products/999999/image', { key: missing })).status, 404);
});
