export type StockLevel = 'out' | 'low' | 'ok';

export function stockLevel(qty: number): StockLevel {
  if (qty <= 0) return 'out';
  if (qty <= 5) return 'low';
  return 'ok';
}

const STYLES: Record<StockLevel, string> = {
  out: 'bg-red-100 text-red-700 ring-red-200',
  low: 'bg-amber-100 text-amber-800 ring-amber-200',
  ok: 'bg-slate-100 text-slate-700 ring-slate-200',
};

export function StockBadge({ quantity }: { quantity: number }) {
  const level = stockLevel(quantity);
  return (
    <span
      data-level={level}
      className={`inline-block min-w-9 rounded-md px-2 py-0.5 text-center text-sm font-semibold tabular-nums ring-1 ring-inset ${STYLES[level]}`}
    >
      {quantity}
    </span>
  );
}
