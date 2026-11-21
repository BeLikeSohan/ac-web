import { FormEvent, useEffect, useState } from 'react';
import { api, Item } from './api';

export default function App() {
  const [items, setItems] = useState<Item[]>([]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const run = async (fn: () => Promise<void>) => {
    try {
      setError(null);
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    run(async () => setItems(await api.list())).finally(() => setLoading(false));
  }, []);

  const add = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    run(async () => {
      const item = await api.create(t);
      setItems((prev) => [item, ...prev]);
      setTitle('');
    });
  };

  const toggle = (item: Item) =>
    run(async () => {
      const updated = await api.update(item.id, { done: !item.done });
      setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
    });

  const remove = (id: number) =>
    run(async () => {
      await api.remove(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
    });

  return (
    <main className="container">
      <h1>Items</h1>
      <form onSubmit={add} className="add-form">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New item…" maxLength={255} />
        <button type="submit" disabled={!title.trim()}>
          Add
        </button>
      </form>

      {error && <p className="error">Error: {error}</p>}
      {loading ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted">No items yet.</p>
      ) : (
        <ul className="list">
          {items.map((item) => (
            <li key={item.id} className={item.done ? 'done' : ''}>
              <label>
                <input type="checkbox" checked={item.done} onChange={() => toggle(item)} />
                <span>{item.title}</span>
              </label>
              <button className="delete" onClick={() => remove(item.id)} aria-label={`Delete ${item.title}`}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
