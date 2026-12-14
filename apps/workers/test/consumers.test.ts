// The handlers against the real database and MinIO (compose stack up, backend migrated and seeded).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { auditLog } from '../src/audit.ts';
import { importCsv, parseCsv } from '../src/csv-import.ts';
import { db } from '../src/db.ts';
import { invoice } from '../src/invoice.ts';
import { lowStock } from '../src/low-stock.ts';
import { BUCKET, ensureBucket, minio } from '../src/storage.ts';

before(() => ensureBucket());
after(() => db.end());

const count = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rowCount;
const base = () => ({ eventId: randomUUID(), at: new Date().toISOString() });

test('the audit consumer writes one row, even if the event arrives twice', async () => {
  const event = { ...base(), actor: 'test', action: 'order.placed', entity: 'order', entityId: 1, data: { a: 1 } };
  await auditLog(event);
  await auditLog(event);
  assert.equal(await count('SELECT 1 FROM audit_log WHERE event_id = $1', [event.eventId]), 1);
  await db.query('DELETE FROM audit_log WHERE event_id = $1', [event.eventId]);
});

test('the low-stock consumer records a notification', async () => {
  const event = { ...base(), warehouseId: 1, productId: 1, available: 2 };
  await lowStock(event);
  assert.equal(await count('SELECT 1 FROM notifications WHERE event_id = $1', [event.eventId]), 1);
  await db.query('DELETE FROM notifications WHERE event_id = $1', [event.eventId]);
});

test('the invoice consumer stores a PDF; an unknown order fails', async () => {
  const order = (await db.query('INSERT INTO orders (dealer_id, warehouse_id) VALUES (1, 1) RETURNING id')).rows[0].id;
  await db.query('INSERT INTO order_items (order_id, product_id, qty, unit_price) VALUES ($1, 1, 2, 100)', [order]);
  const key = `invoices/order-${order}.pdf`;
  await invoice({ ...base(), orderId: order }, 'order.placed');
  const stat = await minio.statObject(BUCKET, key);
  assert.equal((await db.query('SELECT size::int FROM files WHERE key = $1', [key])).rows[0].size, stat.size);
  await assert.rejects(invoice({ ...base(), orderId: 999999999 }, 'order.placed'), /not found/);
  await db.query('DELETE FROM orders WHERE id = $1', [order]);
  await db.query('DELETE FROM files WHERE key = $1', [key]);
  await minio.removeObject(BUCKET, key);
});

test('CSV import adds products and serial numbers, once', async () => {
  const model = `Test Import ${randomUUID()}`;
  const csv = `model,category,price,serial,warehouse_id\r\n${model},tv,100.50,${model}-1,1\r\n${model},tv,100.50,${model}-2,2\r\n`;
  assert.equal(await importCsv(csv), 2);
  await importCsv(csv);
  assert.equal(await count('SELECT 1 FROM products WHERE model = $1', [model]), 1);
  assert.equal(await count('SELECT 1 FROM serial_numbers WHERE serial LIKE $1', [`${model}-%`]), 2);
  await db.query('DELETE FROM serial_numbers WHERE serial LIKE $1', [`${model}-%`]);
  await db.query('DELETE FROM products WHERE model = $1', [model]);
});

test('a bad CSV is rejected', () => {
  assert.throws(() => parseCsv('name,price\n'), /first line/);
  assert.throws(() => parseCsv('model,category,price,serial,warehouse_id\nX,car,1,,\n'), /row 2/);
});
