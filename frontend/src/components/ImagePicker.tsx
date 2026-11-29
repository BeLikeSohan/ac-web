import { ImagePlus, X } from 'lucide-react';
import { useRef, type ChangeEvent } from 'react';
import type { ProductImage } from '../lib/types';

/** Must match the backend's checks (type from the bytes, IMAGE_MAX_BYTES, per-product cap). */
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES = 8;

/** A picked file that is not uploaded yet; `preview` is an object URL. */
export interface PendingImage {
  key: string;
  file: File;
  preview: string;
}

/** Splits picked files into acceptable ones and human-readable problems. */
export function checkFiles(files: File[], room: number): { ok: File[]; problems: string[] } {
  const ok: File[] = [];
  const problems: string[] = [];
  for (const f of files) {
    if (!ACCEPTED_IMAGE_TYPES.includes(f.type)) problems.push(`${f.name}: use a JPEG, PNG or WebP image`);
    else if (f.size > MAX_IMAGE_BYTES) problems.push(`${f.name}: larger than 5 MB`);
    else if (ok.length >= room) problems.push(`${f.name}: a product can have at most ${MAX_IMAGES} images`);
    else ok.push(f);
  }
  return { ok, problems };
}

interface Props {
  /** Already uploaded images that are kept. */
  existing: ProductImage[];
  pending: PendingImage[];
  onAdd: (files: File[]) => void;
  onRemoveExisting: (id: string) => void;
  onRemovePending: (key: string) => void;
}

/** Thumbnails of kept + newly picked images, each removable, plus an "Add images" tile. */
export function ImagePicker({ existing, pending, onAdd, onRemoveExisting, onRemovePending }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const count = existing.length + pending.length;

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // picking the same file again still fires change
    if (files.length) onAdd(files);
  };

  const tiles = [
    ...existing.map((img, i) => ({ key: img.id, src: img.url, label: `Image ${i + 1}`, remove: () => onRemoveExisting(img.id) })),
    ...pending.map((p) => ({ key: p.key, src: p.preview, label: p.file.name, remove: () => onRemovePending(p.key) })),
  ];

  return (
    <div>
      <label htmlFor="product-images" className="label">
        Images
      </label>
      <ul className="grid grid-cols-4 gap-2" aria-label="Product images">
        {tiles.map((t, i) => (
          <li key={t.key} className="group relative aspect-square overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200">
            <img src={t.src} alt={t.label} className="h-full w-full object-cover" />
            {i === 0 && <span className="absolute bottom-1 left-1 rounded bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-medium text-white">Main</span>}
            <button
              type="button"
              onClick={t.remove}
              aria-label={`Remove ${t.label}`}
              className="absolute right-1 top-1 rounded-full bg-slate-900/70 p-1 text-white hover:bg-slate-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
        {count < MAX_IMAGES && (
          <li>
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 text-xs text-slate-500 hover:border-brand-500 hover:text-brand-600"
            >
              <ImagePlus className="h-5 w-5" />
              Add images
            </button>
          </li>
        )}
      </ul>
      <input
        ref={input}
        id="product-images"
        type="file"
        accept={ACCEPTED_IMAGE_TYPES.join(',')}
        multiple
        className="sr-only"
        onChange={onChange}
      />
      <p className="mt-1.5 text-xs text-slate-500">
        JPEG, PNG or WebP, up to 5 MB each, {MAX_IMAGES} at most. The first image is the main one; the bot sends it to customers.
      </p>
    </div>
  );
}
