import { Check, CheckCircle2, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** How long the "getting ready" screen runs before showing success, and how long success stays up. */
export const PREPARE_MS = 3500;
export const SUCCESS_MS = 1500;

const TASKS = ['Setting up your shop', 'Preparing your product catalog', 'Training your shop assistant', 'Connecting your channels'];

/**
 * Step 4: a short "getting everything ready" screen. Purely cosmetic: everything was
 * saved in earlier steps. Ticks off tasks, shows success, then calls onDone.
 */
export function FinishStep({ shopName, onDone }: { shopName: string; onDone: () => void }) {
  const [elapsed, setElapsed] = useState(0);
  const [success, setSuccess] = useState(false);
  // Kept in a ref so a new callback identity doesn't restart the timers.
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const tick = PREPARE_MS / TASKS.length;
    const timers = TASKS.map((_, i) => setTimeout(() => setElapsed(i + 1), tick * (i + 1)));
    timers.push(setTimeout(() => setSuccess(true), PREPARE_MS));
    timers.push(setTimeout(() => doneRef.current(), PREPARE_MS + SUCCESS_MS));
    return () => timers.forEach(clearTimeout);
  }, []);

  if (success) {
    return (
      <div className="flex flex-col items-center py-10 text-center animate-pop-in" role="status">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:text-emerald-700">
          <CheckCircle2 className="h-9 w-9" />
        </span>
        <h2 className="mt-5 text-xl font-semibold tracking-tight text-slate-900">You’re all set!</h2>
        <p className="mt-1.5 text-sm text-slate-500">{shopName} is ready. Taking you to your dashboard…</p>
        <button type="button" className="btn-primary mt-6" onClick={onDone}>
          Go to dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="py-6" role="status" aria-label="Getting everything ready">
      <div className="flex flex-col items-center text-center">
        <Loader2 className="h-10 w-10 animate-spin text-brand-500" />
        <h2 className="mt-4 text-lg font-semibold text-slate-900">Getting everything ready…</h2>
      </div>
      <ul className="mx-auto mt-6 max-w-xs space-y-3">
        {TASKS.map((t, i) => {
          const done = i < elapsed;
          const active = i === elapsed;
          return (
            <li key={t} className={`flex items-center gap-3 text-sm ${done ? 'text-slate-900' : active ? 'text-slate-700' : 'text-slate-400'}`}>
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                  done ? 'bg-emerald-500 text-white' : active ? 'border-2 border-brand-500' : 'border-2 border-slate-200'
                }`}
              >
                {done && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              {t}
            </li>
          );
        })}
      </ul>
      <div className="mx-auto mt-6 h-1.5 max-w-xs overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-brand-500 transition-[width] duration-700 ease-out" style={{ width: `${(elapsed / TASKS.length) * 100}%` }} />
      </div>
    </div>
  );
}
