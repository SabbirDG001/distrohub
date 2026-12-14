// Kafka topics and event payloads shared by the backend (producer) and the workers (consumers).
export const TOPICS = {
  orderPlaced: 'order.placed',
  stockUpdated: 'stock.updated',
  shipmentDispatched: 'shipment.dispatched',
  stockLow: 'stock.low',
  audit: 'audit',
  importRequested: 'import.requested',
  deadLetter: 'dead-letter',
} as const;

type Base = { eventId: string; at: string };
type Item = { productId: number; qty: number };

export type Events = {
  'order.placed': Base & { orderId: number; dealerId: number; warehouseId: number; items: Item[] };
  'stock.updated': Base & { warehouseId: number; productIds: number[] };
  'shipment.dispatched': Base & { shipmentId: number; orderId: number; trackingNo: string; carrier: string };
  'stock.low': Base & { warehouseId: number; productId: number; available: number };
  audit: Base & { actor: string; action: string; entity: string; entityId: number; data: object };
  'import.requested': Base & { key: string; requestedBy: string };
};
export type Topic = keyof Events;
