import type { Events } from '@distrohub/shared';
import { db } from './db.ts';

export async function lowStock(event: Events['stock.low']) {
  const { warehouseId, productId, available, eventId } = event;
  const message = `Low stock: product ${productId} in warehouse ${warehouseId} has ${available} available`;
  console.warn(message);
  await db.query(
    `INSERT INTO notifications (kind, message, data, event_id) VALUES ('low_stock', $1, $2, $3)
     ON CONFLICT (event_id) DO NOTHING`,
    [message, JSON.stringify({ warehouseId, productId, available }), eventId],
  );
}
