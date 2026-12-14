import { useState } from 'react';
import { useApi } from '../api.ts';
import type { Product, Stock as Row, Warehouse } from '../types.ts';
import { Card, Status, Table } from '../ui.tsx';

export function Stock() {
  const warehouses = useApi<Warehouse[]>('/warehouses');
  const products = useApi<Product[]>('/products');
  const [selected, setSelected] = useState<number>();
  const id = selected ?? warehouses.data?.[0]?.id;
  const stock = useApi<Row[]>('/stock');

  if (!warehouses.data || !products.data || !stock.data) {
    return <Status errors={[warehouses.error, products.error, stock.error]} loading />;
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {warehouses.data.map((w) => (
          <button
            key={w.id}
            onClick={() => setSelected(w.id)}
            aria-pressed={w.id === id}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm ${w.id === id ? 'bg-indigo-600 text-white' : 'border border-slate-300 bg-white'}`}
          >
            {w.name} · {w.city}
          </button>
        ))}
      </div>
      <Card>
        <Table
          head={['Product', 'Category', 'On hand', 'Reserved', 'Available']}
          rows={stock.data
            .filter((s) => s.warehouse_id === id)
            .map((s) => {
              const p = products.data!.find((x) => x.id === s.product_id);
              return [p?.model, p?.category, s.quantity, s.reserved, <span className="font-semibold">{s.available}</span>];
            })}
        />
      </Card>
    </div>
  );
}
