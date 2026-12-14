import { write } from './db.ts';
import { invalidateStock } from './redis.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Item = { productId: number; qty: number };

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
    await client.query(
      `INSERT INTO audit_log (actor, action, entity, entity_id, data) VALUES ($1, 'order.placed', 'order', $2, $3)`,
      [actor, orderId, JSON.stringify({ dealerId, warehouseId, items })],
    );
    await client.query('COMMIT');
    await invalidateStock(warehouseId);
    return { ...order, items: priced };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
