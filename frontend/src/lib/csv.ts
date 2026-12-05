/** Body for POST /api/stores/:id/products (the subset onboarding fills in). */
export interface NewProduct {
  name: string;
  sku: string;
  price: number;
  stock_quantity: number;
  category: string | null;
  description: string | null;
}

export interface CsvImportResult {
  products: NewProduct[];
  /** One message per rejected row, e.g. "Row 3: price must be greater than 0". */
  errors: string[];
}

export const CSV_COLUMNS = ['name', 'sku', 'price', 'stock', 'category', 'description'] as const;

export const CSV_TEMPLATE =
  'name,sku,price,stock,category,description\n' +
  'Cotton Panjabi,PJ-001,1450,12,Panjabi,"Soft cotton, sizes M-XL"\n' +
  'Jamdani Saree,SR-104,5200,3,Saree,Handwoven\n';

/** Minimal RFC 4180 parser: quoted fields, "" escapes, commas and newlines inside quotes. */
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

/** Turns CSV text into product bodies. The header row decides column order; name, sku and price are required. */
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
    products.push({
      name: name.slice(0, 200),
      sku: sku.slice(0, 64),
      price: Math.round(price * 100) / 100,
      stock_quantity: stock,
      category: get('category').slice(0, 100) || null,
      description: get('description').slice(0, 5000) || null,
    });
  });

  return { products, errors };
}
