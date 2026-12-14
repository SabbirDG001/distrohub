import { useApi } from '../api.ts';
import type { Order, Product, SalesDay, Stock, StockSummary, Warehouse } from '../types.ts';
import { Card, money, Pill, Status, Table } from '../ui.tsx';

const LOW_STOCK = 10;

const Tile = ({ label, value }: { label: string; value: string | number }) => (
  <Card>
    <p className="text-sm text-slate-500">{label}</p>
    <p className="mt-1 text-3xl font-semibold">{value}</p>
  </Card>
);

/** One series, so one hue and no legend. Every column is hoverable and focusable. */
function SalesChart({ days }: { days: SalesDay[] }) {
  const max = Math.max(1, ...days.map((d) => Number(d.total)));
  return (
    <>
      <p className="mb-2 text-xs text-slate-500">Peak day scale: {money(max)}</p>
      <div className="flex h-48 items-stretch gap-0.5 border-b border-slate-200">
        {days.map((d, i) => (
          <div key={d.day} tabIndex={0} className="group relative flex flex-1 flex-col justify-end outline-none hover:bg-slate-50 focus:bg-slate-50">
            <div
              className="mx-auto w-full max-w-6 rounded-t bg-indigo-600"
              style={{ height: `${(Number(d.total) / max) * 100}%`, minHeight: d.orders ? 2 : 0 }}
            />
            <div
              className={`pointer-events-none absolute top-0 z-10 hidden rounded-lg bg-slate-900 px-3 py-2 text-xs whitespace-nowrap text-white group-hover:block group-focus:block ${i < days.length / 2 ? 'left-0' : 'right-0'}`}
            >
              <p className="font-semibold">{money(d.total)}</p>
              <p className="text-slate-300">{d.day} · {d.orders} orders</p>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-slate-500">
        <span>{days[0]?.day}</span>
        <span>{days.at(-1)?.day}</span>
      </div>
    </>
  );
}

export function Dashboard() {
  const sales = useApi<SalesDay[]>('/reports/sales');
  const summary = useApi<StockSummary[]>('/reports/stock-summary');
  const stock = useApi<Stock[]>('/stock');
  const products = useApi<Product[]>('/products');
  const warehouses = useApi<Warehouse[]>('/warehouses');
  const orders = useApi<Order[]>('/orders');

  const all = [sales, summary, stock, products, warehouses, orders];
  if (!sales.data || !summary.data || !stock.data || !products.data || !warehouses.data || !orders.data) {
    return <Status errors={all.map((r) => r.error)} loading />;
  }

  const today = sales.data.at(-1)!;
  // the report buckets by UTC day, so this list does too
  const todays = orders.data.filter((o) => o.created_at.startsWith(today.day));
  const low = stock.data.filter((s) => s.available < LOW_STOCK).sort((a, b) => a.available - b.available);
  const maxUnits = Math.max(1, ...summary.data.map((w) => w.available));

  return (
    <div className="space-y-5">
      <Status errors={all.map((r) => r.error)} />
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Orders today (UTC)" value={today.orders} />
        <Tile label="Sales today" value={money(today.total)} />
        <Tile label="Units available" value={money(summary.data.reduce((n, w) => n + w.available, 0))} />
        <Tile label="Low-stock lines" value={low.length} />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Sales, last 14 days">
          <SalesChart days={sales.data} />
        </Card>
        <Card title="Available stock by warehouse">
          <ul className="space-y-4">
            {summary.data.map((w) => (
              <li key={w.warehouse_id} title={`${w.available} available, ${w.reserved} reserved`}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{w.name}</span>
                  <span className="text-slate-500">{money(w.available)}</span>
                </div>
                <div className="h-3 rounded bg-slate-100">
                  <div className="h-3 rounded bg-indigo-600" style={{ width: `${(w.available / maxUnits) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Today's orders">
          <Table
            head={['Order', 'Status', 'Total']}
            rows={todays.map((o) => [`#${o.id}`, <Pill value={o.status} />, money(o.total)])}
            empty="No orders today."
          />
        </Card>
        <Card title={`Low stock (under ${LOW_STOCK} available)`}>
          <Table
            head={['Product', 'Warehouse', 'Available']}
            rows={low.map((s) => [
              products.data!.find((p) => p.id === s.product_id)?.model,
              warehouses.data!.find((w) => w.id === s.warehouse_id)?.name,
              <span className="font-semibold text-red-600">{s.available}</span>,
            ])}
            empty="Nothing is low."
          />
        </Card>
      </div>
    </div>
  );
}
