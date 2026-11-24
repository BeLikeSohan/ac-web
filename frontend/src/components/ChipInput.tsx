import { X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';

interface Props {
  id: string;
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  helper?: string;
}

/** Type a value and press Enter or comma to turn it into a chip. */
export function ChipInput({ id, label, value, onChange, placeholder, helper }: Props) {
  const [draft, setDraft] = useState('');

  const commit = () => {
    const parts = draft.split(',').map((s) => s.trim()).filter(Boolean);
    setDraft('');
    const fresh = parts.filter((p, i) => !value.some((v) => v.toLowerCase() === p.toLowerCase()) && parts.indexOf(p) === i);
    if (fresh.length) onChange([...value, ...fresh]);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-surface px-2 py-1.5 shadow-card transition-colors hover:border-slate-300 focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
        {value.map((chip) => (
          <span key={chip} className="inline-flex items-center gap-1 rounded-md bg-brand-50 py-0.5 pl-2 pr-1 text-sm font-medium text-brand-700 ring-1 ring-inset ring-brand-200">
            {chip}
            <button type="button" onClick={() => onChange(value.filter((c) => c !== chip))} aria-label={`Remove ${chip}`} className="rounded-full p-0.5 hover:bg-brand-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={commit}
          placeholder={value.length ? '' : placeholder}
          className="min-h-7 min-w-24 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-slate-400"
        />
      </div>
      {helper && <p className="helper">{helper}</p>}
    </div>
  );
}
