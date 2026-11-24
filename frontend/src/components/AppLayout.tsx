import { LayoutDashboard, LogOut, Menu, MessageCircle, Package, Settings, ShoppingBag, Sparkles, Store, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { CreateStoreScreen } from '../pages/CreateStoreScreen';
import { Spinner } from './Spinner';

const NAV: { to: string; label: string; icon: LucideIcon; end?: boolean }[] = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/products', label: 'Products', icon: Package },
  { to: '/app/orders', label: 'Orders', icon: ShoppingBag },
  { to: '/app/conversations', label: 'Conversations', icon: MessageCircle },
  { to: '/app/playground', label: 'Playground', icon: Sparkles },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

export function AppLayout() {
  const { merchant, logout } = useAuth();
  const { stores, store, loading, error, select } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();

  // Close the mobile menu after navigating.
  useEffect(() => setMenuOpen(false), [pathname]);

  if (loading) return <Spinner label="Loading your shop…" />;
  if (error) {
    return (
      <div className="p-10 text-center" role="alert">
        <p className="text-lg font-semibold">We could not load your stores.</p>
        <p className="text-slate-600">{error.message}</p>
        <button className="btn-primary mt-4" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    );
  }
  if (stores.length === 0) return <CreateStoreScreen />;

  return (
    <div className="min-h-screen md:flex">
      {menuOpen && <div className="fixed inset-0 z-30 bg-slate-900/40 md:hidden" onClick={() => setMenuOpen(false)} aria-hidden />}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 transform border-r border-slate-200 bg-white p-4 transition-transform md:static md:translate-x-0 ${
          menuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xl font-bold text-brand-700">
            <Store className="h-6 w-6" /> AstroCommerce
          </div>
          <button className="md:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu">
            <X className="h-6 w-6" />
          </button>
        </div>
        <nav aria-label="Main" className="space-y-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex min-h-11 items-center gap-3 rounded-lg px-3 text-base font-medium ${
                  isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-700 hover:bg-slate-100'
                }`
              }
            >
              <Icon className="h-5 w-5" /> {label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <button className="btn-ghost px-2 md:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu className="h-6 w-6" />
          </button>
          <label htmlFor="store-switcher" className="sr-only">
            Store
          </label>
          <select
            id="store-switcher"
            className="input w-auto max-w-[14rem] font-medium"
            value={store?.id ?? ''}
            onChange={(e) => select(e.target.value)}
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-slate-600 sm:inline">{merchant?.name}</span>
            <button className="btn-ghost" onClick={logout}>
              <LogOut className="h-5 w-5" /> <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
