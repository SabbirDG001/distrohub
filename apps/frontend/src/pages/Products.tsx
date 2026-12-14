import { useApi } from '../api.ts';
import type { Product } from '../types.ts';
import { money, Status } from '../ui.tsx';

// placeholders until images are uploaded to MinIO (Phase 6)
const icons: Record<Product['category'], string> = { fridge: '🧊', tv: '📺', ac: '❄️', phone: '📱' };

export function Products() {
  const { data, error } = useApi<Product[]>('/products');
  if (!data) return <Status errors={[error]} loading />;
  return (
    <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {data.map((p) => (
        <li key={p.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div role="img" aria-label={`${p.category} placeholder image`} className="flex h-36 items-center justify-center bg-linear-to-br from-indigo-50 to-slate-200 text-5xl">
            {icons[p.category]}
          </div>
          <div className="p-4">
            <p className="text-xs tracking-wide text-slate-500 uppercase">{p.category}</p>
            <p className="font-medium">{p.model}</p>
            <p className="mt-1 text-indigo-700">{money(p.price)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
