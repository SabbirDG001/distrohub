import { type FormEvent, useState } from 'react';
import { api, useApi } from '../api.ts';
import { currentUser, hasRole } from '../auth.ts';
import type { Dealer, Order, Product, Stock, Warehouse } from '../types.ts';
import { button, Card, field, money, Pill, Status, Table, when } from '../ui.tsx';

const emptyLine = { productId: '', qty: '1' };

function NewOrder({ products, warehouses, onPlaced }: { products: Product[]; warehouses: Warehouse[]; onPlaced: () => void }) {
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? 0);
  const [lines, setLines] = useState([emptyLine]);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const stock = useApi<Stock[]>('/stock');

  const set = (i: number, change: Partial<typeof emptyLine>) =>
    setLines(lines.map((l, j) => (i === j ? { ...l, ...change } : l)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const order = await api<{ id: number }>('/orders', {
        dealerId: currentUser().dealerId,
        warehouseId,
        items: lines.map((l) => ({ productId: Number(l.productId), qty: Number(l.qty) })),
      });
      setMessage({ ok: true, text: `Order #${order.id} placed.` });
      setLines([emptyLine]);
      stock.reload();
      onPlaced();
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    }
    setBusy(false);
  }

  const available = (productId: number) =>
    stock.data?.find((s) => s.warehouse_id === warehouseId && s.product_id === productId)?.available ?? 0;

  return (
    <Card title="Place an order">
      <form onSubmit={submit} className="space-y-3">
        <label className="flex items-center gap-2 text-sm">
          Warehouse
          <select className={field} value={warehouseId} onChange={(e) => setWarehouseId(Number(e.target.value))}>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        {lines.map((line, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <select required aria-label="Product" className={`${field} min-w-64`} value={line.productId} onChange={(e) => set(i, { productId: e.target.value })}>
              <option value="">Choose a product…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.model} — {money(p.price)} ({available(p.id)} available)</option>
              ))}
            </select>
            <input required aria-label="Quantity" type="number" min="1" className={`${field} w-24`} value={line.qty} onChange={(e) => set(i, { qty: e.target.value })} />
            {lines.length > 1 && (
              <button type="button" className="cursor-pointer text-sm text-slate-500" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                Remove
              </button>
            )}
          </div>
        ))}
        <div className="flex items-center gap-4">
          <button type="button" className="cursor-pointer text-sm font-medium text-indigo-700" onClick={() => setLines([...lines, emptyLine])}>
            + Add product
          </button>
          <button className={button} disabled={busy}>Place order</button>
          {message && <span role="status" className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</span>}
        </div>
      </form>
    </Card>
  );
}

export function Orders() {
  const staff = hasRole('super_admin', 'warehouse_manager');
  const orders = useApi<Order[]>('/orders');
  const products = useApi<Product[]>('/products');
  const warehouses = useApi<Warehouse[]>('/warehouses');
  // only staff may list dealers
  const dealers = useApi<Dealer[]>(staff ? '/dealers' : null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<number>();

  if (!orders.data || !products.data || !warehouses.data) {
    return <Status errors={[orders.error, products.error, warehouses.error]} loading />;
  }

  async function act(order: Order, action: 'approve' | 'dispatch') {
    setBusy(order.id);
    setError(undefined);
    try {
      await api(`/orders/${order.id}/${action}`, {});
    } catch (err) {
      setError((err as Error).message);
    }
    orders.reload();
    setBusy(undefined);
  }

  const next = { placed: 'approve', approved: 'dispatch' } as const;

  return (
    <div className="space-y-5">
      {!staff && <NewOrder products={products.data} warehouses={warehouses.data} onPlaced={orders.reload} />}
      <Status errors={[error, orders.error]} />
      <Card title={staff ? 'All orders' : 'My orders'}>
        <Table
          head={['Order', 'Placed', ...(staff ? ['Dealer'] : []), 'Warehouse', 'Items', 'Total', 'Status']}
          rows={orders.data.map((o) => {
            const action = o.status === 'placed' || o.status === 'approved' ? next[o.status] : undefined;
            return [
              `#${o.id}`,
              when(o.created_at),
              ...(staff ? [dealers.data?.find((d) => d.id === o.dealer_id)?.name] : []),
              warehouses.data!.find((w) => w.id === o.warehouse_id)?.name,
              <ul>
                {o.items?.map((i) => (
                  <li key={i.productId}>{i.qty} × {products.data!.find((p) => p.id === i.productId)?.model}</li>
                ))}
              </ul>,
              money(o.total),
              <div className="flex flex-col items-start gap-2">
                <Pill value={o.status} />
                {staff && action && (
                  <button className={`${button} capitalize`} disabled={busy === o.id} onClick={() => act(o, action)}>
                    {action}
                  </button>
                )}
              </div>,
            ];
          })}
          empty="No orders yet."
        />
      </Card>
    </div>
  );
}
