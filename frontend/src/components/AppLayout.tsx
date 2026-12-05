import { ChevronsUpDown, LayoutDashboard, LogOut, Menu, MessageCircle, Package, Settings, ShoppingBag, Sparkles, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { Logo, ThemeToggle } from './Brand';
import { Spinner } from './Spinner';

type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean };

const NAV: { heading: string; items: NavItem[] }[] = [
  {
    heading: 'Manage',
    items: [
      { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/app/products', label: 'Products', icon: Package },
      { to: '/app/orders', label: 'Orders', icon: ShoppingBag },
      { to: '/app/conversations', label: 'Conversations', icon: MessageCircle },
    ],
  },
  {
    heading: 'Assistant',
    items: [
      { to: '/app/playground', label: 'Playground', icon: Sparkles },
      { to: '/app/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const ALL_ITEMS = NAV.flatMap((g) => g.items);

const initials = (name?: string) =>
  (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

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
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="card max-w-md text-center" role="alert">
          <p className="text-lg font-semibold">We could not load your stores.</p>
          <p className="mt-1 text-sm text-slate-500">{error.message}</p>
          <button className="btn-primary mt-5" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  // Merchants without a store finish guided setup first.
  if (stores.length === 0) return <Navigate to="/onboarding" replace />;

  const current = ALL_ITEMS.find((i) => (i.end ? pathname === i.to : pathname.startsWith(i.to)));

  return (
    <div className="min-h-screen md:flex">
      {menuOpen && <div className="overlay z-30 md:hidden" onClick={() => setMenuOpen(false)} aria-hidden />}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 transform flex-col border-r border-slate-200 bg-surface transition-transform duration-200 md:sticky md:top-0 md:h-screen md:translate-x-0 md:bg-page ${
          menuOpen ? 'translate-x-0 shadow-pop' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <Logo />
          <button className="btn-icon md:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-3 pb-2">
          <label htmlFor="store-switcher" className="mb-1 block px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Store
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md bg-brand-100 text-xs font-bold text-brand-700">
              {initials(store?.name)}
            </span>
            <select
              id="store-switcher"
              className="input !bg-none pl-10 pr-8 font-medium"
              value={store?.id ?? ''}
              onChange={(e) => select(e.target.value)}
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <ChevronsUpDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          </div>
        </div>

        <nav aria-label="Main" className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
          {NAV.map((group) => (
            <div key={group.heading}>
              <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{group.heading}</p>
              <div className="space-y-0.5">
                {group.items.map(({ to, label, icon: Icon, end }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      `group relative flex min-h-9 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-surface text-slate-900 shadow-card ring-1 ring-slate-200 dark:bg-slate-100'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon className={`h-[18px] w-[18px] ${isActive ? 'text-brand-600 dark:text-brand-700' : 'text-slate-400 group-hover:text-slate-600'}`} />
                        {label}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-1.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-200 to-slate-300 text-xs font-semibold text-slate-700">
              {initials(merchant?.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-900">{merchant?.name}</p>
              <p className="truncate text-xs text-slate-500">{merchant?.email}</p>
            </div>
            <button className="btn-icon" onClick={logout} aria-label="Log out" title="Log out">
              <LogOut className="h-[18px] w-[18px]" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-page/80 px-4 backdrop-blur-md md:px-8">
          <button className="btn-icon md:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
            <span className="truncate text-slate-500">{store?.name}</span>
            {current && (
              <>
                <span className="text-slate-300">/</span>
                <span className="truncate font-medium text-slate-900">{current.label}</span>
              </>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 animate-rise-in p-4 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
