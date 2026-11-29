import { zodResolver } from '@hookform/resolvers/zod';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ChipInput } from '../components/ChipInput';
import { Field } from '../components/Field';
import { checkFiles, ImagePicker, MAX_IMAGES, type PendingImage } from '../components/ImagePicker';
import { useToast } from '../context/ToastContext';
import { useSaveProduct, useSyncProductImages } from '../hooks/useProducts';
import { productFormSchema, type ProductFormValues } from '../lib/schemas';
import type { Product } from '../lib/types';

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function toFormValues(p?: Product): ProductFormValues {
  const a = p?.attributes ?? {};
  return {
    name: p?.name ?? '',
    sku: p?.sku ?? '',
    category: p?.category ?? '',
    price: p ? String(p.price) : '',
    stock: p ? String(p.stock_quantity) : '0',
    description: p?.description ?? '',
    sizes: asList(a.sizes),
    colors: asList(a.colors),
    tags: asList(a.tags),
  };
}

/** Builds the API body. Other attribute keys already on the product are kept. */
export function toPayload(v: ProductFormValues, existing?: Product) {
  const attrs: Record<string, unknown> = { ...(existing?.attributes ?? {}) };
  for (const key of ['sizes', 'colors', 'tags'] as const) {
    if (v[key].length) attrs[key] = v[key];
    else delete attrs[key];
  }
  return {
    name: v.name,
    sku: v.sku,
    category: v.category || null,
    price: Number(v.price),
    stock_quantity: Number(v.stock),
    description: v.description || null,
    attributes: Object.keys(attrs).length ? attrs : null,
  };
}

interface Props {
  storeId: string;
  currency: string;
  /** Undefined = add a new product. */
  product?: Product;
  categories: string[];
  onClose: () => void;
}

export function ProductDrawer({ storeId, currency, product, categories, onClose }: Props) {
  const toast = useToast();
  const save = useSaveProduct(storeId);
  const syncImages = useSyncProductImages(storeId);
  // Image changes are staged here and applied after the product itself is saved.
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [pending, setPending] = useState<PendingImage[]>([]);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  useEffect(() => () => pendingRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);
  const kept = (product?.images ?? []).filter((img) => !removedIds.includes(img.id));

  const addFiles = (files: File[]) => {
    const { ok, problems } = checkFiles(files, MAX_IMAGES - kept.length - pending.length);
    problems.forEach((p) => toast.error(p));
    setPending((list) => [
      ...list,
      ...ok.map((file) => ({ key: `${file.name}-${file.lastModified}-${Math.random()}`, file, preview: URL.createObjectURL(file) })),
    ]);
  };
  const removePending = (key: string) =>
    setPending((list) => {
      const gone = list.find((p) => p.key === key);
      if (gone) URL.revokeObjectURL(gone.preview);
      return list.filter((p) => p.key !== key);
    });
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ProductFormValues>({ resolver: zodResolver(productFormSchema), defaultValues: toFormValues(product) });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const onSubmit = async (v: ProductFormValues) => {
    let saved;
    try {
      saved = await save.mutateAsync({ id: product?.id, body: toPayload(v, product) });
    } catch (e) {
      toast.error((e as Error).message);
      return;
    }
    if (removedIds.length || pending.length) {
      try {
        await syncImages.mutateAsync({ productId: saved.id, files: pending.map((p) => p.file), removeIds: removedIds });
      } catch (e) {
        toast.error(`Product saved, but the images were not: ${(e as Error).message}`);
        onClose();
        return;
      }
    }
    toast.success(product ? 'Product updated' : 'Product added');
    onClose();
  };
  const busy = save.isPending || syncImages.isPending;

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="overlay" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={product ? 'Edit product' : 'Add product'}
        className="relative flex h-full w-full max-w-lg animate-slide-in flex-col border-l border-slate-200 bg-surface shadow-pop"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{product ? 'Edit product' : 'Add product'}</h2>
            <p className="mt-0.5 text-sm text-slate-500">{product ? product.sku : 'New items are indexed for AI search after saving.'}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="btn-icon -mr-2 -mt-1">
            <X className="h-5 w-5" />
          </button>
        </header>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <Field label="Name" registration={register('name')} error={errors.name?.message} />
            <div className="grid grid-cols-2 gap-4">
              <Field label="SKU" registration={register('sku')} error={errors.sku?.message} />
              <div>
                <label htmlFor="category" className="label">
                  Category
                </label>
                {/* A native combobox: pick an existing category or type a new one. */}
                <input id="category" list="category-options" className="input" autoComplete="off" {...register('category')} />
                <datalist id="category-options">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label={`Price (${currency})`} type="number" step="0.01" inputMode="decimal" registration={register('price')} error={errors.price?.message} />
              <Field label="Stock" type="number" step="1" inputMode="numeric" registration={register('stock')} error={errors.stock?.message} />
            </div>
            <div>
              <label htmlFor="description" className="label">
                Description
              </label>
              <textarea id="description" rows={3} className="input resize-y py-2.5 leading-relaxed" {...register('description')} />
              {errors.description && <p className="field-error">{errors.description.message}</p>}
            </div>
            <ImagePicker
              existing={kept}
              pending={pending}
              onAdd={addFiles}
              onRemoveExisting={(id) => setRemovedIds((ids) => [...ids, id])}
              onRemovePending={removePending}
            />
            <Controller control={control} name="sizes" render={({ field }) => <ChipInput id="sizes" label="Sizes" placeholder="S, M, L…  press Enter" value={field.value} onChange={field.onChange} />} />
            <Controller control={control} name="colors" render={({ field }) => <ChipInput id="colors" label="Colors" placeholder="Red, Blue…  press Enter" value={field.value} onChange={field.onChange} />} />
            <Controller
              control={control}
              name="tags"
              render={({ field }) => (
                <ChipInput
                  id="tags"
                  label="Tags"
                  placeholder="punjabi, পাঞ্জাবি…"
                  value={field.value}
                  onChange={field.onChange}
                  helper="Other names customers might use, in English, Bangla or Banglish (e.g. punjabi, পাঞ্জাবি). They help the bot understand what customers are asking for."
                />
              )}
            />
          </div>
          <footer className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50/60 px-6 py-4">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : product ? 'Save changes' : 'Add product'}
            </button>
          </footer>
        </form>
      </aside>
    </div>
  );
}
