import { useApi } from '../api.ts';
import type { AuditRow } from '../types.ts';
import { Card, Status, Table, when } from '../ui.tsx';

export function AuditLog() {
  const { data, error } = useApi<AuditRow[]>('/audit');
  if (!data) return <Status errors={[error]} loading />;
  return (
    <Card>
      <Table
        head={['When', 'Who', 'Action', 'Record', 'Details']}
        rows={data.map((a) => [when(a.created_at), a.actor, a.action, `${a.entity} #${a.entity_id}`, <code className="text-xs break-all text-slate-500">{JSON.stringify(a.data)}</code>])}
      />
    </Card>
  );
}
