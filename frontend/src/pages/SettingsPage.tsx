import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { BotPersonalityCard } from '../components/BotPersonalityCard';
import { PageHeader } from '../components/Brand';
import { ShopInfoCard } from '../components/ShopInfoCard';
import { Field } from '../components/Field';
import { TelegramCard } from '../components/TelegramCard';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { storeSettingsSchema, type BotPersonalityValues, type ShopInfoValues, type StoreSettingsValues } from '../lib/schemas';
import type { Store } from '../lib/types';

export function SettingsPage() {
  const { store } = useStore();
  if (!store) return null;
  // Keyed so the forms reset when the merchant switches store.
  return (
    <div key={store.id} className="max-w-3xl space-y-6">
      <PageHeader title="Settings" description="Your store details, shop info, bot personality and connected channels." />
      <StoreDetailsForm store={store} />
      <ShopInfoSection store={store} />
      <BotPersonalitySection store={store} />
      <TelegramSection store={store} />
    </div>
  );
}

/** Replace the saved store in the cached list so the whole app sees the change. */
function useStoreCache() {
  const qc = useQueryClient();
  return (updated: Store) => {
    qc.setQueryData<Store[]>(['stores'], (old) => old?.map((s) => (s.id === updated.id ? { ...s, ...updated } : s)));
    return qc.invalidateQueries({ queryKey: ['stores'] });
  };
}

function StoreDetailsForm({ store }: { store: Store }) {
  const toast = useToast();
  const cache = useStoreCache();
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<StoreSettingsValues>({
    resolver: zodResolver(storeSettingsSchema),
    defaultValues: { name: store.name, currency: store.currency },
  });

  const save = useMutation({
    mutationFn: (v: StoreSettingsValues) =>
      api<Store>(`/api/stores/${store.id}`, { method: 'PATCH', body: { name: v.name, currency: v.currency } }),
    onSuccess: (updated) => {
      void cache(updated);
      toast.success('Store details saved');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="card !p-0">
      <div className="border-b border-slate-200 px-6 py-4">
        <h2 className="card-title">Store details</h2>
        <p className="card-subtitle">How your shop appears to customers.</p>
      </div>
      <div className="space-y-5 p-6">
      <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
        <Field label="Store name" registration={register('name')} error={errors.name?.message} />
        <Field label="Currency" maxLength={3} placeholder="BDT" className="uppercase" registration={register('currency')} error={errors.currency?.message} />
      </div>
      </div>
      <div className="flex items-center justify-end gap-3 rounded-b-xl border-t border-slate-200 bg-slate-50/60 px-6 py-3">
        {isDirty && <span className="text-sm text-slate-500">Unsaved changes</span>}
        <button type="submit" className="btn-primary" disabled={save.isPending || !isDirty}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}

/** PATCH /api/stores/:id { shop_info } -> Store */
function ShopInfoSection({ store }: { store: Store }) {
  const toast = useToast();
  const cache = useStoreCache();
  const save = useMutation({
    mutationFn: (v: ShopInfoValues) =>
      api<Store>(`/api/stores/${store.id}`, { method: 'PATCH', body: { shop_info: v.shop_info || null } }),
    onSuccess: (updated) => {
      void cache(updated);
      toast.success('Shop info saved');
    },
    onError: (e) => toast.error(e.message),
  });
  return <ShopInfoCard shopInfo={store.shop_info ?? null} saving={save.isPending} onSave={(v) => save.mutate(v)} />;
}

/** PATCH /api/stores/:id { bot_tone, bot_persona } -> Store */
function BotPersonalitySection({ store }: { store: Store }) {
  const toast = useToast();
  const cache = useStoreCache();
  const save = useMutation({
    mutationFn: (v: BotPersonalityValues) =>
      api<Store>(`/api/stores/${store.id}`, { method: 'PATCH', body: { bot_tone: v.bot_tone, bot_persona: v.bot_persona || null } }),
    onSuccess: (updated) => {
      void cache(updated);
      toast.success('Bot personality saved');
    },
    onError: (e) => toast.error(e.message),
  });
  return <BotPersonalityCard tone={store.bot_tone} persona={store.bot_persona} saving={save.isPending} onSave={(v) => save.mutate(v)} />;
}

/**
 * Connecting checks the token with Telegram and starts long polling on the backend:
 *   POST   /api/stores/:id/telegram  { bot_token }  -> Store
 *   DELETE /api/stores/:id/telegram                 -> Store
 */
function TelegramSection({ store }: { store: Store }) {
  const toast = useToast();
  const cache = useStoreCache();
  const qc = useQueryClient();

  const connect = useMutation({
    mutationFn: (bot_token: string) => api<Store>(`/api/stores/${store.id}/telegram`, { method: 'POST', body: { bot_token } }),
    onSuccess: (updated) => {
      void cache({ ...updated, telegram_connected: true });
      toast.success('Telegram connected');
    },
    onError: (e) => toast.error(e.message),
  });

  const disconnect = useMutation({
    mutationFn: () => api<Store | null>(`/api/stores/${store.id}/telegram`, { method: 'DELETE' }),
    onSuccess: () => {
      void cache({ ...store, telegram_connected: false, telegram_bot_username: null });
      void qc.invalidateQueries({ queryKey: ['stores'] });
      toast.success('Telegram disconnected');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <TelegramCard
      connected={store.telegram_connected}
      botUsername={store.telegram_bot_username}
      connecting={connect.isPending}
      disconnecting={disconnect.isPending}
      onConnect={(t) => connect.mutate(t)}
      onDisconnect={() => disconnect.mutate()}
    />
  );
}
