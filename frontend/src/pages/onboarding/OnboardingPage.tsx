import { Check } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo, ThemeToggle } from '../../components/Brand';
import { Spinner } from '../../components/Spinner';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { ChannelStep } from './ChannelStep';
import { FinishStep } from './FinishStep';
import { ProductsStep } from './ProductsStep';
import { ShopStep } from './ShopStep';

type StepId = 'shop' | 'products' | 'channel' | 'finish';

const STEPS: { id: StepId; label: string; title: string; subtitle: string }[] = [
  { id: 'shop', label: 'Shop', title: 'Create your shop', subtitle: 'Tell us a little about your business. You can change this later.' },
  { id: 'products', label: 'Products', title: 'Add your products', subtitle: 'Your bot answers customers using only the products you add here.' },
  { id: 'channel', label: 'Channel', title: 'Connect a chat channel', subtitle: 'Choose where customers will chat with your shop’s assistant.' },
  { id: 'finish', label: 'Done', title: '', subtitle: '' },
];

/**
 * Guided setup shown right after sign-up (and to any merchant without a store):
 * shop -> products -> channel -> a short "getting ready" screen -> dashboard.
 */
export function OnboardingPage() {
  const { logout } = useAuth();
  const { store, loading, error, created } = useStore();
  const navigate = useNavigate();
  // A merchant who already has a shop (e.g. refreshed mid-way) continues from the products step.
  const [step, setStep] = useState<StepId | null>(null);

  if (loading) return <Spinner label="Loading…" />;
  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6" role="alert">
        <p className="text-sm text-slate-600">{error.message}</p>
      </div>
    );
  }

  const current: StepId = step ?? (store ? 'products' : 'shop');
  const index = STEPS.findIndex((s) => s.id === current);
  const meta = STEPS[index]!;
  const finishing = current === 'finish';

  return (
    <div className="min-h-screen bg-page">
      <header className="flex h-16 items-center justify-between px-5">
        <Logo />
        <div className="flex items-center gap-1">
          <ThemeToggle />
          {!finishing && (
            <button type="button" className="btn-ghost" onClick={logout}>
              Log out
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 pb-16 pt-4 sm:pt-8">
        <ol aria-label="Setup progress" className="mb-8 flex items-center gap-2">
          {STEPS.map((s, i) => {
            const done = i < index;
            const active = i === index;
            return (
              <li key={s.id} className="flex flex-1 items-center gap-2" aria-current={active ? 'step' : undefined}>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors ${
                    done ? 'bg-brand-600 text-white' : active ? 'bg-brand-100 text-brand-700 ring-2 ring-brand-500' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                </span>
                <span className={`hidden text-sm font-medium sm:inline ${active ? 'text-slate-900' : 'text-slate-500'}`}>{s.label}</span>
                {i < STEPS.length - 1 && <span className={`h-px flex-1 ${done ? 'bg-brand-500' : 'bg-slate-200'}`} aria-hidden />}
              </li>
            );
          })}
        </ol>

        <div className="card animate-rise-in" key={current}>
          {!finishing && (
            <div className="mb-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">
                Step {index + 1} of {STEPS.length - 1}
              </p>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">{meta.title}</h1>
              <p className="mt-1 text-sm text-slate-500">{meta.subtitle}</p>
            </div>
          )}

          {current === 'shop' && (
            <ShopStep
              onCreated={(s) => {
                created(s);
                setStep('products');
              }}
            />
          )}
          {current === 'products' && store && <ProductsStep store={store} onNext={() => setStep('channel')} />}
          {current === 'channel' && store && <ChannelStep store={store} onNext={() => setStep('finish')} />}
          {finishing && <FinishStep shopName={store?.name ?? 'Your shop'} onDone={() => navigate('/app', { replace: true })} />}
        </div>
      </main>
    </div>
  );
}
