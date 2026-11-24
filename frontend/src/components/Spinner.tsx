import { Loader2 } from 'lucide-react';

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 p-12 text-sm text-slate-500" role="status">
      <Loader2 className="h-5 w-5 animate-spin text-brand-500" />
      <span>{label}</span>
    </div>
  );
}
