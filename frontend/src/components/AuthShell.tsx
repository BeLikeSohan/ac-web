import { Store } from 'lucide-react';
import type { ReactNode } from 'react';

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2 text-2xl font-bold text-brand-700">
          <Store className="h-7 w-7" /> AstroCommerce
        </div>
        <div className="card">
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="mb-6 mt-1 text-slate-600">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
