import type { ReactNode } from 'react';

export const money = (v: string | number) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
export const when = (v: string | null) => (v ? new Date(v).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export const Card = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    {title && <h2 className="mb-4 text-sm font-semibold text-slate-700">{title}</h2>}
    {children}
  </section>
);

export const Status = ({ errors = [], loading }: { errors?: (string | undefined)[]; loading?: boolean }) => {
  const message = errors.find(Boolean);
  if (message) return <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{message}</p>;
  return loading ? <p className="text-sm text-slate-500">Loading…</p> : null;
};

const tones: Record<string, string> = {
  placed: 'bg-amber-100 text-amber-800',
  approved: 'bg-blue-100 text-blue-800',
  dispatched: 'bg-emerald-100 text-emerald-800',
  delivered: 'bg-emerald-100 text-emerald-800',
  pending: 'bg-amber-100 text-amber-800',
};

export const Pill = ({ value }: { value: string }) => (
  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[value] ?? 'bg-slate-100 text-slate-700'}`}>{value}</span>
);

export function Table({ head, rows, empty = 'Nothing here yet.' }: { head: string[]; rows: ReactNode[][]; empty?: string }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
            {head.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            // the first cell is each row's id or name
            <tr key={String(cells[0]) + i} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
              {cells.map((c, j) => <td key={j} className="px-3 py-2.5 align-top">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const button =
  'rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer disabled:cursor-default';
export const field = 'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm';
