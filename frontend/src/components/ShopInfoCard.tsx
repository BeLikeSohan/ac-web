import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { SHOP_INFO_MAX_LENGTH, shopInfoSchema, type ShopInfoValues } from '../lib/schemas';

const EXAMPLE = `We sell men's panjabi, polo t-shirts, sandals and women's hijabs.
Shop: House 12, Road 5, Mirpur 10, Dhaka. Open 10am–9pm, closed Friday.
Delivery: 60 BDT inside Dhaka (1–2 days), 120 BDT outside Dhaka (3–5 days).
Payment: cash on delivery, bKash, Nagad.`;

interface Props {
  shopInfo: string | null;
  saving?: boolean;
  onSave: (values: ShopInfoValues) => void;
}

/** What the bot tells customers who ask general questions about the shop. */
export function ShopInfoCard({ shopInfo, saving = false, onSave }: Props) {
  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isDirty },
  } = useForm<ShopInfoValues>({
    resolver: zodResolver(shopInfoSchema),
    defaultValues: { shop_info: shopInfo ?? '' },
  });
  // After a save the parent passes the stored value back: make it the new baseline.
  useEffect(() => {
    reset({ shop_info: shopInfo ?? '' });
  }, [shopInfo, reset]);
  const length = watch('shop_info').length;
  const tooLong = length > SHOP_INFO_MAX_LENGTH;

  return (
    <form onSubmit={handleSubmit(onSave)} noValidate className="card !p-0">
      <div className="border-b border-slate-200 px-6 py-4">
        <h2 className="card-title">Shop info</h2>
        <p className="card-subtitle">
          What your bot tells customers who ask “what do you sell?”, “where is your shop?” or about delivery and payment.
        </p>
      </div>
      <div className="p-6">
        <div className="flex items-baseline justify-between">
          <label htmlFor="shop_info" className="label">
            About your shop
          </label>
          <span className={`text-xs tabular-nums ${tooLong ? 'text-red-600 dark:text-red-700' : 'text-slate-500'}`} data-testid="shop-info-counter">
            {length} / {SHOP_INFO_MAX_LENGTH}
          </span>
        </div>
        <textarea
          id="shop_info"
          rows={6}
          className={`input resize-y py-2.5 leading-relaxed ${errors.shop_info ? '!border-red-500 focus:!ring-red-500/15' : ''}`}
          placeholder={EXAMPLE}
          aria-invalid={errors.shop_info ? true : undefined}
          {...register('shop_info')}
        />
        <p className="helper">
          Write it in plain words, in any language. The bot shares these facts as written. Product names, prices and stock always come from your
          catalog, so you don't need to list them here.
        </p>
        {errors.shop_info && (
          <p className="field-error" role="alert">
            {errors.shop_info.message}
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-3 rounded-b-xl border-t border-slate-200 bg-slate-50/60 px-6 py-3">
        {isDirty && <span className="text-sm text-slate-500">Unsaved changes</span>}
        <button type="submit" className="btn-primary" disabled={saving || !isDirty}>
          {saving ? 'Saving…' : 'Save shop info'}
        </button>
      </div>
    </form>
  );
}
