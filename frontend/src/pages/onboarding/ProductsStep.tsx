import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, PencilLine, Upload } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { Field } from '../../components/Field';
import { useToast } from '../../context/ToastContext';
import { useSaveProduct } from '../../hooks/useProducts';
import { api } from '../../lib/api';
import { CSV_TEMPLATE, csvToProducts, type CsvImportResult, type NewProduct } from '../../lib/csv';
import { quickProductSchema, type QuickProductValues } from '../../lib/schemas';
import type { Product, Store } from '../../lib/types';

type Mode = 'manual' | 'csv';

/** Step 2: add a few products by hand or import a CSV. Skippable. */
export function ProductsStep({ store, onNext }: { store: Store; onNext: () => void }) {
  const [mode, setMode] = useState<Mode>('manual');
  const [added, setAdded] = useState<string[]>([]);
  const addNames = (names: string[]) => setAdded((old) => [...old, ...names]);

  return (
    <div>
      <div role="tablist" aria-label="How to add products" className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
        {(
          [
            { id: 'manual', label: 'Add manually', icon: PencilLine },
            { id: 'csv', label: 'Import CSV', icon: FileSpreadsheet },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={mode === id}
            onClick={() => setMode(id)}
            className={`flex min-h-9 items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors ${
              mode === id ? 'bg-surface text-slate-900 shadow-card ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {mode === 'manual' ? <ManualForm store={store} onAdded={(n) => addNames([n])} /> : <CsvImport store={store} onImported={addNames} />}
      </div>

      {added.length > 0 && (
        <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4" data-testid="added-products">
          <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4" />
            {added.length} product{added.length === 1 ? '' : 's'} added
          </p>
          <p className="mt-1 truncate text-sm text-emerald-700">{added.join(', ')}</p>
        </div>
      )}

      <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-200 pt-5">
        <p className="text-sm text-slate-500">You can add more products any time.</p>
        <button type="button" className={added.length ? 'btn-primary' : 'btn-secondary'} onClick={onNext}>
          {added.length ? 'Continue' : 'Skip for now'}
        </button>
      </div>
    </div>
  );
}

function ManualForm({ store, onAdded }: { store: Store; onAdded: (name: string) => void }) {
  const toast = useToast();
  const save = useSaveProduct(store.id);
  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<QuickProductValues>({
    resolver: zodResolver(quickProductSchema),
    defaultValues: { name: '', sku: '', price: '', stock: '0', category: '' },
  });

  const onSubmit = async (v: QuickProductValues) => {
    try {
      const p = await save.mutateAsync({
        body: { name: v.name, sku: v.sku, price: Number(v.price), stock_quantity: Number(v.stock), category: v.category || null },
      });
      onAdded(p.name);
      reset();
      setFocus('name');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not add the product');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Product name" placeholder="Cotton Panjabi" registration={register('name')} error={errors.name?.message} />
        <Field label="SKU" placeholder="PJ-001" registration={register('sku')} error={errors.sku?.message} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={`Price (${store.currency})`} inputMode="decimal" registration={register('price')} error={errors.price?.message} />
        <Field label="Stock" inputMode="numeric" registration={register('stock')} error={errors.stock?.message} />
        <Field label="Category" placeholder="Optional" registration={register('category')} error={errors.category?.message} />
      </div>
      <button type="submit" className="btn-secondary" disabled={isSubmitting}>
        {isSubmitting ? 'Adding…' : 'Add product'}
      </button>
    </form>
  );
}

function CsvImport({ store, onImported }: { store: Store; onImported: (names: string[]) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<CsvImportResult | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failures, setFailures] = useState<string[]>([]);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // Allow re-picking the same file after fixing it.
    if (!file) return;
    setFileName(file.name);
    setFailures([]);
    setParsed(csvToProducts(await file.text()));
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'products-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // One request per product, in order, so a bad row doesn't stop the rest.
  const runImport = async () => {
    if (!parsed) return;
    const total = parsed.products.length;
    const names: string[] = [];
    const failed: string[] = [];
    setProgress({ done: 0, total });
    for (const [i, body] of parsed.products.entries()) {
      try {
        const p = await api<Product>(`/api/stores/${store.id}/products`, { method: 'POST', body });
        names.push(p.name);
      } catch (e) {
        failed.push(`${body.sku}: ${e instanceof Error ? e.message : 'failed'}`);
      }
      setProgress({ done: i + 1, total });
    }
    await qc.invalidateQueries({ queryKey: ['products', store.id] });
    setProgress(null);
    setParsed(null);
    setFileName(null);
    setFailures(failed);
    if (names.length) {
      onImported(names);
      toast.success(`Imported ${names.length} product${names.length === 1 ? '' : 's'}`);
    }
  };

  const importing = progress !== null;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border-2 border-dashed border-slate-200 p-6 text-center">
        <Upload className="mx-auto h-6 w-6 text-slate-400" />
        <p className="mt-2 text-sm font-medium text-slate-700">{fileName ?? 'Choose a CSV file'}</p>
        <p className="mt-1 text-xs text-slate-500">
          Required: <span className="font-medium text-slate-600">name, sku, price</span>. Optional: stock, category, description, sizes, colors,
          tags.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Separate list values with <code className="font-mono">;</code> (e.g. M; L; XL). Any other column, like material or brand, is saved as a
          product detail.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <label className="btn-secondary cursor-pointer">
            Choose file
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="CSV file"
              onChange={onFile}
              disabled={importing}
            />
          </label>
          <button type="button" className="btn-ghost" onClick={downloadTemplate}>
            <Download className="h-4 w-4" />
            Template
          </button>
        </div>
      </div>

      {parsed && (
        <div className="space-y-3">
          {parsed.products.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">SKU</th>
                    <th className="px-3 py-2 text-right font-medium">Price</th>
                    <th className="px-3 py-2 text-right font-medium">Stock</th>
                    <th className="hidden px-3 py-2 font-medium sm:table-cell">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsed.products.slice(0, 5).map((p) => (
                    <tr key={p.sku}>
                      <td className="truncate px-3 py-2 text-slate-900">{p.name}</td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-600">{p.sku}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.price}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.stock_quantity}</td>
                      <td className="hidden max-w-[14rem] px-3 py-2 text-xs text-slate-500 sm:table-cell">
                        <AttributeSummary attributes={p.attributes} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {parsed.products.length > 5 && (
                <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">and {parsed.products.length - 5} more…</p>
              )}
            </div>
          )}
          {parsed.errors.length > 0 && <ErrorList title={`${parsed.errors.length} row(s) will be skipped`} items={parsed.errors} />}
          <button type="button" className="btn-primary" disabled={importing || parsed.products.length === 0} onClick={runImport}>
            {importing
              ? `Importing ${progress.done}/${progress.total}…`
              : `Import ${parsed.products.length} product${parsed.products.length === 1 ? '' : 's'}`}
          </button>
        </div>
      )}

      {failures.length > 0 && <ErrorList title={`${failures.length} product(s) could not be imported`} items={failures} />}
    </div>
  );
}

/** One line per attribute in the CSV preview, e.g. "Sizes: M, L" / "Material: Cotton". */
function AttributeSummary({ attributes }: { attributes: NewProduct['attributes'] }) {
  const entries = Object.entries(attributes ?? {});
  if (!entries.length) return <span className="text-slate-400">—</span>;
  return (
    <ul className="space-y-0.5">
      {entries.map(([key, value]) => (
        <li key={key} className="truncate" title={`${key}: ${Array.isArray(value) ? value.join(', ') : value}`}>
          <span className="font-medium capitalize text-slate-600">{key}:</span> {Array.isArray(value) ? value.join(', ') : value}
        </li>
      ))}
    </ul>
  );
}

function ErrorList({ title, items }: { title: string; items: string[] }) {
  return (
    <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {items.slice(0, 5).map((e) => (
          <li key={e}>{e}</li>
        ))}
        {items.length > 5 && <li>and {items.length - 5} more</li>}
      </ul>
    </div>
  );
}
