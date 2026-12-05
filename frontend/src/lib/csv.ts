/** Product attribute values the backend accepts: string, string list or number. */
export type AttributeValue = string | string[] | number;

/** Body for POST /api/stores/:id/products (the subset onboarding fills in). */
export interface NewProduct {
  name: string;
  sku: string;
  price: number;
  stock_quantity: number;
  category: string | null;
  description: string | null;
  /** sizes / colors / tags lists plus any extra columns (material, brand, …). */
  attributes: Record<string, AttributeValue> | null;
}

export interface CsvImportResult {
  products: NewProduct[];
  /** One message per rejected row, e.g. "Row 3: price must be greater than 0". */
  errors: string[];
}

/** Columns that map to product fields. Every other column becomes an attribute. */
const FIELD_COLUMNS = ['name', 'sku', 'price', 'stock', 'category', 'description'];

/**
 * List columns, stored under the same keys the product editor uses. Singular and
 * British spellings are accepted as headers.
 */
const LIST_COLUMNS: Record<string, 'sizes' | 'colors' | 'tags'> = {
  sizes: 'sizes',
  size: 'sizes',
  colors: 'colors',
  color: 'colors',
  colours: 'colors',
  colour: 'colors',
  tags: 'tags',
  tag: 'tags',
};

/** Backend limits (product.dto.ts). */
const MAX_LIST_ITEMS = 50;
const MAX_TEXT = 200;
const MAX_KEY = 100;

export const CSV_TEMPLATE =
  'name,sku,price,stock,category,description,sizes,colors,tags,material\n' +
  'Cotton Panjabi,PJ-001,1450,12,Panjabi,Soft cotton for everyday wear,M; L; XL,White; Navy,punjabi; পাঞ্জাবি; eid,Cotton\n' +
  'Jamdani Saree,SR-104,5200,3,Saree,Handwoven,,Red; Gold,saree; শাড়ি,Muslin\n';

/** "M; L | XL" -> ["M", "L", "XL"]. Commas also work when the cell is quoted. */
export function splitList(cell: string): string[] {
  const seen = new Set<string>();
  for (const part of cell.split(/[;|,]/)) {
    const v = part.trim().slice(0, MAX_TEXT);
    if (v) seen.add(v);
  }
  return [...seen].slice(0, MAX_LIST_ITEMS);
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, ''); // Excel adds a BOM.

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  // Drop blank lines.
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

/**
 * Turns CSV text into product bodies. The header row decides column order; name, sku
 * and price are required. sizes / colors / tags become lists; any other column
 * (material, brand, fabric, …) becomes an attribute, numeric cells as numbers.
 */
export function csvToProducts(text: string): CsvImportResult {
  const [header, ...rows] = parseCsv(text);
  if (!header) return { products: [], errors: ['The file is empty.'] };

  const cols = header.map((h) => h.trim().toLowerCase());
  const missing = (['name', 'sku', 'price'] as const).filter((c) => !cols.includes(c));
  if (missing.length) return { products: [], errors: [`Missing column(s): ${missing.join(', ')}`] };

  const products: NewProduct[] = [];
  const errors: string[] = [];
  const seenSkus = new Set<string>();

  rows.forEach((r, idx) => {
    const line = idx + 2; // 1-based, after the header.
    const get = (c: string) => (r[cols.indexOf(c)] ?? '').trim();
    const name = get('name');
    const sku = get('sku');
    const price = Number(get('price'));
    const stockRaw = get('stock');
    const stock = stockRaw === '' ? 0 : Number(stockRaw);

    if (!name) return errors.push(`Row ${line}: name is required`);
    if (!sku) return errors.push(`Row ${line}: sku is required`);
    if (seenSkus.has(sku)) return errors.push(`Row ${line}: duplicate sku "${sku}"`);
    if (!Number.isFinite(price) || price <= 0) return errors.push(`Row ${line}: price must be greater than 0`);
    if (!Number.isInteger(stock) || stock < 0) return errors.push(`Row ${line}: stock must be 0 or more (whole number)`);

    seenSkus.add(sku);
    const attributes = rowAttributes(cols, r);
    products.push({
      name: name.slice(0, 200),
      sku: sku.slice(0, 64),
      price: Math.round(price * 100) / 100,
      stock_quantity: stock,
      category: get('category').slice(0, 100) || null,
      description: get('description').slice(0, 5000) || null,
      attributes: Object.keys(attributes).length ? attributes : null,
    });
  });

  return { products, errors };
}

function rowAttributes(cols: string[], row: string[]): Record<string, AttributeValue> {
  const attrs: Record<string, AttributeValue> = {};
  cols.forEach((col, i) => {
    const cell = (row[i] ?? '').trim();
    if (!col || !cell || FIELD_COLUMNS.includes(col)) return;
    const listKey = LIST_COLUMNS[col];
    if (listKey) {
      const items = splitList(cell);
      // "size" and "sizes" columns in one file are merged.
      if (items.length) attrs[listKey] = [...new Set([...((attrs[listKey] as string[]) ?? []), ...items])].slice(0, MAX_LIST_ITEMS);
      return;
    }
    const key = col.slice(0, MAX_KEY);
    const n = Number(cell);
    attrs[key] = /^-?\d+(\.\d+)?$/.test(cell) && Number.isFinite(n) ? n : cell.slice(0, MAX_TEXT);
  });
  return attrs;
}
