import { type ComponentType, useState } from 'react';
import { currentUser, hasRole, logout, type Role } from './auth.ts';
import { AuditLog } from './pages/AuditLog.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Dealers } from './pages/Dealers.tsx';
import { Orders } from './pages/Orders.tsx';
import { Products } from './pages/Products.tsx';
import { Shipments } from './pages/Shipments.tsx';
import { Stock } from './pages/Stock.tsx';

const staff: Role[] = ['super_admin', 'warehouse_manager'];

// who sees what; matches the role checks in apps/backend/src/app.ts
const menu: { name: string; roles: Role[]; page: ComponentType }[] = [
  { name: 'Dashboard', roles: staff, page: Dashboard },
  { name: 'Products', roles: [...staff, 'dealer', 'delivery'], page: Products },
  { name: 'Stock', roles: [...staff, 'dealer'], page: Stock },
  { name: 'Orders', roles: [...staff, 'dealer'], page: Orders },
  { name: 'Shipments', roles: [...staff, 'delivery'], page: Shipments },
  { name: 'Dealers', roles: staff, page: Dealers },
  { name: 'Audit log', roles: ['super_admin'], page: AuditLog },
];

export function App() {
  const items = menu.filter((m) => hasRole(...m.roles));
  const [selected, setSelected] = useState(items[0]?.name);
  const current = items.find((m) => m.name === selected);
  const user = currentUser();
  const role = user.roles.find((r) => menu.some((m) => m.roles.includes(r as Role)));
  const Page = current?.page;

  return (
    <div className="min-h-screen md:flex">
      <aside className="flex shrink-0 flex-col bg-slate-900 p-4 text-slate-300 md:sticky md:top-0 md:h-screen md:w-56">
        <p className="mb-6 px-3 text-lg font-semibold text-white">DistroHub</p>
        <nav className="flex flex-wrap gap-1 md:flex-col">
          {items.map((m) => (
            <button
              key={m.name}
              onClick={() => setSelected(m.name)}
              aria-current={m === current ? 'page' : undefined}
              className={`cursor-pointer rounded-lg px-3 py-2 text-left text-sm ${m === current ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
            >
              {m.name}
            </button>
          ))}
        </nav>
        <div className="mt-4 border-t border-slate-700 px-3 pt-4 text-sm md:mt-auto">
          <p className="font-medium text-white">{user.name}</p>
          <p className="text-xs text-slate-400">{role?.replace('_', ' ') ?? 'no role'}</p>
          <button onClick={logout} className="mt-3 cursor-pointer text-indigo-300 hover:text-white">Sign out</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-5 md:p-8">
        {Page ? (
          <>
            <h1 className="mb-5 text-2xl font-semibold">{current.name}</h1>
            <Page />
          </>
        ) : (
          <p>Your account has no DistroHub role.</p>
        )}
      </main>
    </div>
  );
}
