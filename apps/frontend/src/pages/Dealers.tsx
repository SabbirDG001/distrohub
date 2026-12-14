import { useApi } from '../api.ts';
import type { Dealer } from '../types.ts';
import { Card, Status, Table } from '../ui.tsx';

export function Dealers() {
  const { data, error } = useApi<Dealer[]>('/dealers');
  if (!data) return <Status errors={[error]} loading />;
  return (
    <Card>
      <Table head={['Name', 'City', 'Phone']} rows={data.map((d) => [d.name, d.city, d.phone])} />
    </Card>
  );
}
