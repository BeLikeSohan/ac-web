import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { AuthShell } from '../components/AuthShell';
import { Field } from '../components/Field';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { createStoreSchema, type CreateStoreValues } from '../lib/schemas';
import type { Store } from '../lib/types';

/** Shown instead of the dashboard until the merchant has at least one store. */
export function CreateStoreScreen() {
  const { created } = useStore();
  const { logout } = useAuth();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateStoreValues>({ resolver: zodResolver(createStoreSchema) });

  const onSubmit = async (v: CreateStoreValues) => {
    try {
      const store = await api<Store>('/api/stores', { method: 'POST', body: v });
      created(store);
      toast.success(`"${store.name}" is ready!`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create the store');
    }
  };

  return (
    <AuthShell title="Create your store" subtitle="Give your shop a name. You can change it later.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Field label="Store name" registration={register('name')} error={errors.name?.message} />
        <button type="submit" className="btn-primary w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Creating…' : 'Create store'}
        </button>
      </form>
      <button onClick={logout} className="btn-ghost mt-2 w-full">
        Log out
      </button>
    </AuthShell>
  );
}
