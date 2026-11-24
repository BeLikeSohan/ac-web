import { Construction, type LucideIcon } from 'lucide-react';
import { useStore } from '../context/StoreContext';

export function PlaceholderPage({ title, description, icon: Icon = Construction }: { title: string; description: string; icon?: LucideIcon }) {
  const { store } = useStore();
  return (
    <div>
      <h1 className="text-2xl font-bold">{title}</h1>
      {store && <p className="text-slate-500">{store.name}</p>}
      <div className="card mt-6 flex flex-col items-center py-14 text-center">
        <Icon className="mb-3 h-10 w-10 text-slate-400" />
        <p className="text-lg font-semibold">Coming soon</p>
        <p className="mt-1 max-w-sm text-slate-600">{description}</p>
      </div>
    </div>
  );
}
