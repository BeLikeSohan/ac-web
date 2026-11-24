import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../context/ToastContext';
import { useAdjustStock } from '../hooks/useProducts';
import type { Product } from '../lib/types';
import { StockBadge } from './StockBadge';

/** Inline stock control: -/+ buttons adjust by 1; "Set" opens a number box. */
export function StockAdjust({ storeId, product }: { storeId: string; product: Product }) {
  const toast = useToast();
  const stock = useAdjustStock(storeId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const run = (body: { set?: number; adjust?: number }) =>
    stock.mutate(
      { id: product.id, ...body },
      { onError: (e) => toast.error(e.message), onSuccess: () => setEditing(false) },
    );

  const submitSet = () => {
    const n = Number(draft);
    if (draft.trim() === '' || !Number.isInteger(n) || n < 0) return toast.error('Stock must be a whole number, 0 or more');
    run({ set: n });
  };

  if (editing) {
    return (
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          submitSet();
        }}
      >
        <input
          autoFocus
          type="number"
          min={0}
          aria-label={`Set stock for ${product.name}`}
          className="input !min-h-8 w-20"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn-primary !min-h-8 !px-3" disabled={stock.isPending}>
          Save
        </button>
        <button type="button" className="btn-ghost !min-h-8 !px-2" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </form>
    );
  }

  const btn = 'flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-surface text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40';
  return (
    <div className="flex items-center gap-1.5">
      <button className={btn} aria-label={`Decrease stock of ${product.name}`} disabled={stock.isPending || product.stock_quantity <= 0} onClick={() => run({ adjust: -1 })}>
        <Minus className="h-4 w-4" />
      </button>
      <StockBadge quantity={product.stock_quantity} />
      <button className={btn} aria-label={`Increase stock of ${product.name}`} disabled={stock.isPending} onClick={() => run({ adjust: 1 })}>
        <Plus className="h-4 w-4" />
      </button>
      <button
        className="link ml-1 text-sm"
        onClick={() => {
          setDraft(String(product.stock_quantity));
          setEditing(true);
        }}
      >
        Set
      </button>
    </div>
  );
}
