import { useApi } from '../api.ts';
import type { Shipment } from '../types.ts';
import { Card, Pill, Status, Table, when } from '../ui.tsx';

export function Shipments() {
  const { data, error } = useApi<Shipment[]>('/shipments');
  if (!data) return <Status errors={[error]} loading />;
  return (
    <Card>
      <Table
        head={['Tracking no', 'Order', 'Dealer', 'From', 'Carrier', 'Status', 'Dispatched']}
        rows={data.map((s) => [s.tracking_no, `#${s.order_id}`, `${s.dealer}, ${s.dealer_city}`, s.warehouse, s.carrier, <Pill value={s.status} />, when(s.dispatched_at)])}
        empty="No shipments yet."
      />
    </Card>
  );
}
