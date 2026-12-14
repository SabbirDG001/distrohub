import { randomBytes } from 'node:crypto';
import { TOPICS } from '@distrohub/shared';
import type { PoolClient } from 'pg';
import { write } from './db.ts';
import { audit, publish } from './events.ts';
import { invalidateStock } from './redis.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Item = { productId: number; qty: number };

const LOW_STOCK_THRESHOLD = Number(process.env.LOW_STOCK_THRESHOLD ?? 5);

/** Announces which of these products are now short. The order is already committed, so this never fails it. */
async function publishLowStock(warehouseId: number, productIds: number[]) {
  try {
    const { rows } = await write.query(
      `SELECT product_id, quantity - reserved AS available FROM stock
       WHERE warehouse_id = $1 AND product_id = ANY($2) AND quantity - reserved < $3`,
      [warehouseId, productIds, LOW_STOCK_THRESHOLD],
    );
    for (const r of rows) {
      await publish(TOPICS.stockLow, warehouseId, { warehouseId, productId: r.product_id, available: r.available });
    }
  } catch (err) {
    console.error('low stock check failed:', (err as Error).message);
  }
}

const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 2147483647;

function parseOrder(body: any): { dealerId: number; warehouseId: number; items: Item[] } {
  const { dealerId, warehouseId, items } = body ?? {};
  if (!isId(dealerId) || !isId(warehouseId)) throw new HttpError(400, 'dealerId and warehouseId must be positive integers');
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'items must be a non-empty array');
  if (!items.every((i) => isId(i?.productId) && isId(i?.qty))) {
    throw new HttpError(400, 'each item needs a positive integer productId and qty');
  }
  if (new Set(items.map((i) => i.productId)).size !== items.length) throw new HttpError(400, 'duplicate productId in items');
  return { dealerId, warehouseId, items };
}

/** Places an order and reserves stock in one transaction on the primary. */
export async function placeOrder(body: unknown, actor: string) {
  const { dealerId, warehouseId, items } = parseOrder(body);
  // fixed lock order, so two orders with the same products cannot deadlock
  items.sort((a, b) => a.productId - b.productId);

  let placed;
  const client = await write.connect();
  try {
    await client.query('BEGIN');
    const dealer = await client.query('SELECT 1 FROM dealers WHERE id = $1', [dealerId]);
    if (!dealer.rowCount) throw new HttpError(400, 'unknown dealerId');

    const priced: (Item & { unitPrice: string })[] = [];
    for (const item of items) {
      const { rows } = await client.query(
        `SELECT s.quantity - s.reserved AS available, p.price
         FROM stock s JOIN products p ON p.id = s.product_id
         WHERE s.warehouse_id = $1 AND s.product_id = $2
         FOR UPDATE OF s`,
        [warehouseId, item.productId],
      );
      if (!rows[0]) throw new HttpError(400, `product ${item.productId} is not stocked in warehouse ${warehouseId}`);
      if (rows[0].available < item.qty) {
        throw new HttpError(409, `insufficient stock for product ${item.productId}: ${rows[0].available} available`);
      }
      await client.query('UPDATE stock SET reserved = reserved + $3 WHERE warehouse_id = $1 AND product_id = $2', [
        warehouseId,
        item.productId,
        item.qty,
      ]);
      priced.push({ ...item, unitPrice: rows[0].price });
    }

    const { rows } = await client.query(
      'INSERT INTO orders (dealer_id, warehouse_id) VALUES ($1, $2) RETURNING id',
      [dealerId, warehouseId],
    );
    const orderId: number = rows[0].id;
    for (const i of priced) {
      await client.query('INSERT INTO order_items (order_id, product_id, qty, unit_price) VALUES ($1, $2, $3, $4)', [
        orderId,
        i.productId,
        i.qty,
        i.unitPrice,
      ]);
    }
    const order = (
      await client.query(
        `UPDATE orders SET total = (SELECT sum(qty * unit_price) FROM order_items WHERE order_id = $1)
         WHERE id = $1 RETURNING id, dealer_id, warehouse_id, status, total, created_at`,
        [orderId],
      )
    ).rows[0];
    await client.query('COMMIT');
    placed = { ...order, items: priced };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  await invalidateStock(warehouseId);
  const productIds = items.map((i) => i.productId);
  await publish(TOPICS.orderPlaced, placed.id, { orderId: placed.id, dealerId, warehouseId, items });
  await publish(TOPICS.stockUpdated, warehouseId, { warehouseId, productIds });
  await audit(actor, 'order.placed', 'order', placed.id, { dealerId, warehouseId, items });
  await publishLowStock(warehouseId, productIds);
  return placed;
}

/** Moves an order on from `from` in one transaction on the primary; the row lock stops it happening twice. */
async function advance<T>(rawId: unknown, from: string, work: (client: PoolClient, order: any) => Promise<T>): Promise<T> {
  const id = Number(rawId);
  if (!isId(id)) throw new HttpError(404, 'order not found');
  const client = await write.connect();
  try {
    await client.query('BEGIN');
    const order = (await client.query('SELECT id, warehouse_id, status FROM orders WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!order) throw new HttpError(404, 'order not found');
    if (order.status !== from) throw new HttpError(409, `order is ${order.status}, not ${from}`);
    const result = await work(client, order);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function approveOrder(id: unknown, actor: string) {
  const approved = await advance(id, 'placed', async (client, order) => {
    await client.query(`UPDATE orders SET status = 'approved' WHERE id = $1`, [order.id]);
    return { id: order.id as number, status: 'approved' };
  });
  await audit(actor, 'order.approved', 'order', approved.id);
  return approved;
}

/** The goods leave: reserved stock is taken off the shelf and a shipment is recorded. */
export async function dispatchOrder(id: unknown, carrier: unknown, actor: string) {
  const name = carrier === undefined ? 'DistroHub Fleet' : typeof carrier === 'string' ? carrier.trim() : '';
  if (!name || name.length > 100) throw new HttpError(400, 'carrier must be a non-empty string of at most 100 characters');
  const { shipment, warehouseId, productIds } = await advance(id, 'approved', async (client, order) => {
    // same product order as placeOrder, so the two cannot deadlock
    await client.query(
      'SELECT 1 FROM stock WHERE warehouse_id = $1 AND product_id IN (SELECT product_id FROM order_items WHERE order_id = $2) ORDER BY product_id FOR UPDATE',
      [order.warehouse_id, order.id],
    );
    await client.query(
      `UPDATE stock s SET quantity = s.quantity - i.qty, reserved = s.reserved - i.qty
       FROM order_items i WHERE i.order_id = $2 AND s.warehouse_id = $1 AND s.product_id = i.product_id`,
      [order.warehouse_id, order.id],
    );
    const { rows } = await client.query(
      `INSERT INTO shipments (order_id, carrier, tracking_no, status, dispatched_at)
       VALUES ($1, $2, $3, 'dispatched', now())
       RETURNING id, order_id, carrier, tracking_no, status, dispatched_at`,
      [order.id, name, `DH-${order.id}-${randomBytes(4).toString('hex')}`],
    );
    await client.query(`UPDATE orders SET status = 'dispatched' WHERE id = $1`, [order.id]);
    const items = await client.query('SELECT product_id FROM order_items WHERE order_id = $1', [order.id]);
    return {
      shipment: rows[0],
      warehouseId: order.warehouse_id as number,
      productIds: items.rows.map((r): number => r.product_id),
    };
  });
  await invalidateStock(warehouseId);
  const { id: shipmentId, order_id: orderId, tracking_no: trackingNo } = shipment;
  await publish(TOPICS.shipmentDispatched, orderId, { shipmentId, orderId, trackingNo, carrier: name });
  await publish(TOPICS.stockUpdated, warehouseId, { warehouseId, productIds });
  await audit(actor, 'shipment.dispatched', 'order', orderId, { trackingNo, carrier: name });
  return shipment;
}
