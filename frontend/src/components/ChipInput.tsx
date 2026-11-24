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
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-300 bg-white p-2 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
        {value.map((chip) => (
          <span key={chip} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-3 pr-1.5 text-sm text-brand-700">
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
          className="min-h-8 min-w-24 flex-1 bg-transparent text-base outline-none placeholder:text-slate-400"
        />
      </div>
      {helper && <p className="mt-1 text-sm text-slate-500">{helper}</p>}
    </div>
  );
}
