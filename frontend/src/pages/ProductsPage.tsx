import { ArrowDown, ArrowUp, ImageOff, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Spinner } from '../components/Spinner';
import { StockAdjust } from '../components/StockAdjust';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useCategories, useProduct, useDeleteProduct, useProducts, useReindex, type ProductQuery } from '../hooks/useProducts';
import type { Product, ProductSort } from '../lib/types';
import { ProductDrawer } from './ProductDrawer';

const PAGE_SIZE = 20;
const SORTS: { value: ProductSort; label: string }[] = [
  { value: 'updated', label: 'Recently updated' },
  { value: 'name', label: 'Name' },
  { value: 'price', label: 'Price' },
  { value: 'stock', label: 'Stock' },
];

export function EmbeddingBadge({ status }: { status: Product['embedding_status'] }) {
  const ready = status === 'ready';
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-sm font-medium ${ready ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
      {ready ? 'AI ready' : 'Pending'}
    </span>
  );
}

export function ProductsPage() {
  const { store } = useStore();
  if (!store) return null;
  // Keyed by store so filters and open drawers reset when the merchant switches store.
  return <ProductsView key={store.id} storeId={store.id} currency={store.currency} />;
}

function ProductsView({ storeId, currency }: { storeId: string; currency: string }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search, 300);
  const [filters, setFilters] = useState({ category: '', inStock: '' as ProductQuery['inStock'], sort: 'updated' as ProductSort, order: 'desc' as 'asc' | 'desc', page: 1 });
  const [drawer, setDrawer] = useState<{ product?: Product } | null>(null);
  const [toDelete, setToDelete] = useState<Product | null>(null);

  // Deep link from the Overview low-stock table: /app/products?edit=<productId>.
  const [params, setParams] = useSearchParams();
  const editId = params.get('edit');
  const linked = useProduct(storeId, editId);
  useEffect(() => {
    if (!editId || linked.isPending) return;
    if (linked.data) setDrawer({ product: linked.data });
    else toast.error('That product could not be found.');
    setParams({}, { replace: true });
  }, [editId, linked.isPending, linked.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new search term goes back to page 1.
  useEffect(() => setFilters((f) => (f.page === 1 ? f : { ...f, page: 1 })), [q]);

  const query: ProductQuery = { ...filters, q, pageSize: PAGE_SIZE };
  const products = useProducts(storeId, query);
  const categories = useCategories(storeId);
  const del = useDeleteProduct(storeId);
  const reindex = useReindex(storeId);

  const setFilter = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const changeSort = (sort: ProductSort) => setFilter({ sort, order: sort === 'updated' ? 'desc' : 'asc' });

  const data = products.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const money = new Intl.NumberFormat('en-BD', { style: 'currency', currency, maximumFractionDigits: 2 });

  const onReindex = () =>
    reindex.mutate(undefined, {
      onSuccess: (r) =>
        r.failed > 0
          ? toast.error(`Re-indexed ${r.reindexed}, but ${r.failed} failed. Try again in a minute.`)
          : toast.success(`AI search updated: ${r.reindexed} re-indexed, ${r.skipped} already up to date.`),
      onError: (e) => toast.error(e.message),
    });

  const onDelete = () => {
    if (!toDelete) return;
    del.mutate(toDelete.id, {
      onSuccess: (r) => {
        toast.success(r.archived ? `"${toDelete.name}" has past orders, so it was archived instead of deleted.` : `"${toDelete.name}" was deleted.`);
        setToDelete(null);
      },
      onError: (e) => {
        toast.error(e.message);
        setToDelete(null);
      },
    });
  };

  const filtered = Boolean(q || filters.category || filters.inStock);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Products</h1>
        <div className="flex gap-2">
          <button className="btn-ghost border border-slate-300" onClick={onReindex} disabled={reindex.isPending}>
            <RefreshCw className={`h-5 w-5 ${reindex.isPending ? 'animate-spin' : ''}`} /> Re-index AI search
          </button>
          <button className="btn-primary" onClick={() => setDrawer({})}>
            <Plus className="h-5 w-5" /> Add product
          </button>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-end gap-3">
        <div className="relative min-w-56 flex-1">
          <label htmlFor="product-search" className="sr-only">
            Search products
          </label>
          <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-slate-400" />
          <input id="product-search" className="input pl-10" placeholder="Search name, SKU or description" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div>
          <label htmlFor="filter-category" className="sr-only">
            Category
          </label>
          <select id="filter-category" className="input" value={filters.category} onChange={(e) => setFilter({ category: e.target.value })}>
            <option value="">All categories</option>
            {categories.data?.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="filter-stock" className="sr-only">
            Availability
          </label>
          <select id="filter-stock" className="input" value={filters.inStock} onChange={(e) => setFilter({ inStock: e.target.value as ProductQuery['inStock'] })}>
            <option value="">Any stock</option>
            <option value="true">In stock</option>
            <option value="false">Out of stock</option>
          </select>
        </div>
        <div className="flex gap-1">
          <label htmlFor="sort-by" className="sr-only">
            Sort by
          </label>
          <select id="sort-by" className="input" value={filters.sort} onChange={(e) => changeSort(e.target.value as ProductSort)}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                Sort: {s.label}
              </option>
            ))}
          </select>
          <button
            className="btn-ghost border border-slate-300 !px-3"
            aria-label={filters.order === 'asc' ? 'Sorted ascending, switch to descending' : 'Sorted descending, switch to ascending'}
            onClick={() => setFilter({ order: filters.order === 'asc' ? 'desc' : 'asc' })}
          >
            {filters.order === 'asc' ? <ArrowUp className="h-5 w-5" /> : <ArrowDown className="h-5 w-5" />}
          </button>
        </div>
      </div>

      <div className="card mt-4 overflow-x-auto !p-0">
        {products.isLoading ? (
          <Spinner label="Loading products…" />
        ) : products.error ? (
          <p className="p-6 text-red-600" role="alert">
            {products.error.message}
          </p>
        ) : !data || data.items.length === 0 ? (
          <p className="p-10 text-center text-slate-600">{filtered ? 'No products match your filters.' : 'No products yet. Add your first one!'}</p>
        ) : (
          <table className="w-full min-w-[56rem] text-left">
            <thead className="border-b border-slate-200 text-sm text-slate-500">
              <tr>
                <th className="p-3 font-medium">Product</th>
                <th className="p-3 font-medium">SKU</th>
                <th className="p-3 font-medium">Category</th>
                <th className="p-3 text-right font-medium">Price</th>
                <th className="p-3 font-medium">Stock</th>
                <th className="p-3 font-medium">AI search</th>
                <th className="p-3 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((p) => (
                <tr key={p.id} className={p.is_active ? '' : 'opacity-60'}>
                  <td className="p-3">
                    <div className="flex items-center gap-3">
                      {p.image_url ? (
                        <img src={p.image_url} alt="" className="h-12 w-12 rounded-lg border border-slate-200 object-cover" />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                          <ImageOff className="h-5 w-5" />
                        </div>
                      )}
                      <span className="font-medium">
                        {p.name}
                        {!p.is_active && <span className="ml-2 text-sm font-normal text-slate-500">(Archived)</span>}
                      </span>
                    </div>
                  </td>
                  <td className="p-3 text-slate-600">{p.sku}</td>
                  <td className="p-3 text-slate-600">{p.category ?? '—'}</td>
                  <td className="p-3 text-right tabular-nums">{money.format(p.price)}</td>
                  <td className="p-3">
                    <StockAdjust storeId={storeId} product={p} />
                  </td>
                  <td className="p-3">
                    <EmbeddingBadge status={p.embedding_status} />
                  </td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      <button className="btn-ghost !px-2" aria-label={`Edit ${p.name}`} onClick={() => setDrawer({ product: p })}>
                        <Pencil className="h-5 w-5" />
                      </button>
                      <button className="btn-ghost !px-2 text-red-600" aria-label={`Delete ${p.name}`} onClick={() => setToDelete(p)}>
                        <Trash2 className="h-5 w-5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {data && data.total > 0 && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>
            {data.total} product{data.total === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            <button className="btn-ghost border border-slate-300" disabled={filters.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>
              Previous
            </button>
            <span>
              Page {filters.page} of {totalPages}
            </span>
            <button className="btn-ghost border border-slate-300" disabled={filters.page >= totalPages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>
              Next
            </button>
          </div>
        </div>
      )}

      {drawer && <ProductDrawer storeId={storeId} currency={currency} product={drawer.product} categories={categories.data ?? []} onClose={() => setDrawer(null)} />}

      <ConfirmDialog open={!!toDelete} title="Delete product?" confirmLabel="Delete" busy={del.isPending} onConfirm={onDelete} onCancel={() => setToDelete(null)}>
        <p>"{toDelete?.name}" will be removed. If customers have already ordered it, it is archived instead so past orders stay intact.</p>
      </ConfirmDialog>
    </div>
  );
}
