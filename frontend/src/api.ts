export interface Item {
  id: number;
  title: string;
  done: boolean;
  createdAt: string;
}

const BASE = import.meta.env.VITE_API_URL ?? '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  list: () => request<Item[]>('/items'),
  create: (title: string) => request<Item>('/items', { method: 'POST', body: JSON.stringify({ title }) }),
  update: (id: number, data: Partial<Pick<Item, 'title' | 'done'>>) =>
    request<Item>(`/items/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  remove: (id: number) => request<void>(`/items/${id}`, { method: 'DELETE' }),
};
