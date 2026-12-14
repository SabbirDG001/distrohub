// Rows as the API returns them. Postgres numeric columns arrive as strings.
export type Product = { id: number; model: string; category: 'fridge' | 'tv' | 'ac' | 'phone'; price: string; image_key: string | null; image_url: string | null };
export type Warehouse = { id: number; name: string; city: string };
export type Dealer = { id: number; name: string; city: string; phone: string };
export type Stock = { warehouse_id: number; product_id: number; quantity: number; reserved: number; available: number };
export type Order = {
  id: number;
  dealer_id: number;
  warehouse_id: number;
  status: 'placed' | 'approved' | 'dispatched' | 'cancelled';
  total: string;
  created_at: string;
  items: { productId: number; qty: number; unitPrice: number }[] | null;
};
export type Shipment = {
  id: number;
  order_id: number;
  carrier: string;
  tracking_no: string;
  status: string;
  dispatched_at: string | null;
  dealer: string;
  dealer_city: string;
  warehouse: string;
};
export type AuditRow = { id: string; actor: string; action: string; entity: string; entity_id: number; data: unknown; created_at: string };
export type StockSummary = { warehouse_id: number; name: string; units: number; reserved: number; available: number };
export type SalesDay = { day: string; orders: number; total: string };
