import { useState } from 'react';
import { api, upload, useApi } from '../api.ts';
import { hasRole } from '../auth.ts';
import type { Product } from '../types.ts';
import { button, money, Status } from '../ui.tsx';

// shown until a product has an uploaded image
const icons: Record<Product['category'], string> = { fridge: '🧊', tv: '📺', ac: '❄️', phone: '📱' };

/** A file input dressed as a button; `busy` stops a second pick while one is uploading. */
const FilePick = ({ label, accept, busy, onPick }: { label: string; accept: string; busy: boolean; onPick: (file: File) => void }) => (
  <label className={`${button} inline-block focus-within:outline-2 ${busy ? 'opacity-50' : ''}`}>
    {label}
    <input
      type="file"
      accept={accept}
      disabled={busy}
      className="sr-only"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = ''; // picking the same file again should upload it again
        if (file) onPick(file);
      }}
    />
  </label>
);

export function Products() {
  const { data, error, reload } = useApi<Product[]>('/products');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const staff = hasRole('super_admin', 'warehouse_manager');

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setFailed(undefined);
    setNotice(undefined);
    try {
      await work();
    } catch (e) {
      setFailed((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const setImage = (id: number, file: File) =>
    run(async () => {
      await api(`/products/${id}/image`, { key: await upload('product-image', file) });
      reload();
    });

  const importCsv = (file: File) =>
    run(async () => {
      await api('/imports', { key: await upload('csv', file) });
      setNotice('Import queued. New products appear here in a few seconds.');
      setTimeout(reload, 3000);
    });

  if (!data) return <Status errors={[error]} loading />;
  return (
    <>
      {staff && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <FilePick label="Import CSV" accept=".csv,text/csv" busy={busy} onPick={importCsv} />
          <p className="text-xs text-slate-500">Columns: model,category,price,serial,warehouse_id</p>
        </div>
      )}
      <div className="mb-4 space-y-2">
        <Status errors={[failed, error]} />
        {notice && <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      </div>
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {data.map((p) => (
          <li key={p.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {p.image_url ? (
              <img src={p.image_url} alt={p.model} className="h-36 w-full bg-slate-100 object-contain" />
            ) : (
              <div role="img" aria-label={`${p.category} placeholder image`} className="flex h-36 items-center justify-center bg-linear-to-br from-indigo-50 to-slate-200 text-5xl">
                {icons[p.category]}
              </div>
            )}
            <div className="p-4">
              <p className="text-xs tracking-wide text-slate-500 uppercase">{p.category}</p>
              <p className="font-medium">{p.model}</p>
              <p className="mt-1 text-indigo-700">{money(p.price)}</p>
              {staff && (
                <div className="mt-3">
                  <FilePick label="Upload image" accept="image/png,image/jpeg,image/webp" busy={busy} onPick={(f) => setImage(p.id, f)} />
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
