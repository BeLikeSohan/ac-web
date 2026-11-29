import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { Product, ProductList, ProductSort, ReindexResult } from '../lib/types';

export interface ProductQuery {
  page: number;
  pageSize: number;
  q: string;
  category: string;
  inStock: '' | 'true' | 'false';
  sort: ProductSort;
  order: 'asc' | 'desc';
}

const base = (storeId: string) => `/api/stores/${storeId}/products`;

/** Maps the UI filter state onto the API's query params, skipping empty ones. */
export function toQueryString(q: ProductQuery): string {
  const p = new URLSearchParams({
    page: String(q.page),
    pageSize: String(q.pageSize),
    sort: q.sort,
    order: q.order,
  });
  if (q.q.trim()) p.set('q', q.q.trim());
  if (q.category) p.set('category', q.category);
  if (q.inStock) p.set('inStock', q.inStock);
  return p.toString();
}

export function useProducts(storeId: string, query: ProductQuery) {
  return useQuery({
    queryKey: ['products', storeId, 'list', query],
    queryFn: () => api<ProductList>(`${base(storeId)}?${toQueryString(query)}`),
    placeholderData: keepPreviousData,
  });
}

export function useProduct(storeId: string, productId: string | null) {
  return useQuery({
    queryKey: ['products', storeId, 'detail', productId],
    queryFn: () => api<Product>(`${base(storeId)}/${productId}`),
    enabled: !!productId,
    retry: false,
  });
}

export function useCategories(storeId: string) {
  return useQuery({
    queryKey: ['products', storeId, 'categories'],
    queryFn: () => api<string[]>(`${base(storeId)}/categories`),
  });
}

/** Every product mutation refreshes the list and the category list. */
function useInvalidate(storeId: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['products', storeId] });
}

export function useSaveProduct(storeId: string) {
  const invalidate = useInvalidate(storeId);
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: unknown }) =>
      id
        ? api<Product>(`${base(storeId)}/${id}`, { method: 'PATCH', body })
        : api<Product>(base(storeId), { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export interface ImageChanges {
  productId: string;
  /** New files to upload, in order. */
  files: File[];
  /** Ids of already-uploaded images to delete. */
  removeIds: string[];
}

/** Applies the image picker's staged changes: deletes first, then one multipart upload. */
export function useSyncProductImages(storeId: string) {
  const invalidate = useInvalidate(storeId);
  return useMutation({
    mutationFn: async ({ productId, files, removeIds }: ImageChanges) => {
      const url = `${base(storeId)}/${productId}/images`;
      let product: Product | null = null;
      for (const id of removeIds) {
        product = await api<Product>(`${url}/${id}`, { method: 'DELETE' });
      }
      if (files.length) {
        const form = new FormData();
        for (const f of files) form.append('images', f, f.name);
        product = await api<Product>(url, { method: 'POST', body: form });
      }
      return product;
    },
    // Also after a partial failure, so the drawer and list show what was saved.
    onSettled: invalidate,
  });
}

export function useAdjustStock(storeId: string) {
  const invalidate = useInvalidate(storeId);
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; set?: number; adjust?: number }) =>
      api<Product>(`${base(storeId)}/${id}/stock`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
}

export function useDeleteProduct(storeId: string) {
  const invalidate = useInvalidate(storeId);
  return useMutation({
    mutationFn: (id: string) => api<{ id: string; archived: boolean }>(`${base(storeId)}/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

export function useReindex(storeId: string) {
  const invalidate = useInvalidate(storeId);
  return useMutation({
    mutationFn: () => api<ReindexResult>(`${base(storeId)}/reindex`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}
