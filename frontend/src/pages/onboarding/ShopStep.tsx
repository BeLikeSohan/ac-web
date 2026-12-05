import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Field } from '../../components/Field';
import { useToast } from '../../context/ToastContext';
import { api } from '../../lib/api';
import { onboardingShopSchema, SHOP_INFO_MAX_LENGTH, type OnboardingShopValues } from '../../lib/schemas';
import type { Store } from '../../lib/types';

/** Step 1: create the merchant's first store. */
export function ShopStep({ onCreated }: { onCreated: (store: Store) => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<OnboardingShopValues>({
    resolver: zodResolver(onboardingShopSchema),
    defaultValues: { name: '', currency: 'BDT', shop_info: '' },
  });

  const onSubmit = async (v: OnboardingShopValues) => {
    try {
      const store = await api<Store>('/api/stores', {
        method: 'POST',
        body: { name: v.name, currency: v.currency, ...(v.shop_info ? { shop_info: v.shop_info } : {}) },
      });
      onCreated(store);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create the shop');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <Field label="Shop name" placeholder="e.g. Dhaka Threads" registration={register('name')} error={errors.name?.message} />
        <Field label="Currency" maxLength={3} registration={register('currency')} error={errors.currency?.message} />
      </div>
      <div>
        <label htmlFor="shop_info" className="label">
          About your shop <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <textarea
          id="shop_info"
          rows={3}
          className="input py-2"
          placeholder="What you sell, where you deliver, how customers pay…"
          {...register('shop_info')}
        />
        {errors.shop_info ? (
          <p className="field-error" role="alert">
            {errors.shop_info.message}
          </p>
        ) : (
          <p className="helper">Your bot uses this to answer questions about delivery and payment. Up to {SHOP_INFO_MAX_LENGTH} characters.</p>
        )}
      </div>
      <div className="flex justify-end pt-2">
        <button type="submit" className="btn-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Creating shop…' : 'Create shop'}
        </button>
      </div>
    </form>
  );
}
