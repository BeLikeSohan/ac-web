export interface EmbeddableProduct {
  name: string;
  category?: string | null;
  description?: string | null;
  attributes?: Record<string, unknown> | null;
}

/** "blouse_piece" -> "Blouse piece" */
const label = (key: string) => {
  const s = key.replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function formatValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map(formatValue)
      .filter((v) => v)
      .join(', ');
  }
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value).trim();
  }
  return '';
}

const sentence = (s: string) => (/[.!?।]$/.test(s) ? s : `${s}.`);

/**
 * The text that gets embedded for a product. Merchant-written `attributes.tags`
 * (synonyms, Banglish/Bangla words) are appended so e.g. "punjabi" or "পাঞ্জাবি"
 * finds "Panjabi". Deterministic: same product -> same string.
 */
export function buildEmbeddingText(product: EmbeddableProduct): string {
  const parts: string[] = [sentence(product.name.trim())];
  if (product.category?.trim()) {
    parts.push(`Category: ${product.category.trim()}.`);
  }
  if (product.description?.trim()) {
    parts.push(sentence(product.description.trim()));
  }

  const attrs = product.attributes ?? {};
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'tags') continue;
    const text = formatValue(value);
    if (text) parts.push(`${label(key)}: ${text}.`);
  }

  // Tags may be an array or a comma-separated string.
  const rawTags = attrs.tags;
  const tags =
    typeof rawTags === 'string' ? rawTags.split(',') : (rawTags as unknown[]);
  const tagText = Array.isArray(tags)
    ? tags
        .map((t) => (typeof t === 'string' ? t.trim() : ''))
        .filter((t) => t)
        .join(', ')
    : '';
  if (tagText) parts.push(`Tags: ${tagText}.`);

  return parts.join(' ');
}
