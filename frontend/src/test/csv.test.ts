import { describe, expect, it } from 'vitest';
import { CSV_TEMPLATE, csvToProducts, parseCsv } from '../lib/csv';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, CRLF and blank lines', () => {
    const text = '﻿name,desc\r\n"Shirt, blue","He said ""hi"""\r\n\r\nPlain,"multi\nline"\n';
    expect(parseCsv(text)).toEqual([
      ['name', 'desc'],
      ['Shirt, blue', 'He said "hi"'],
      ['Plain', 'multi\nline'],
    ]);
  });
});

describe('csvToProducts', () => {
  it('parses the template', () => {
    const { products, errors } = csvToProducts(CSV_TEMPLATE);
    expect(errors).toEqual([]);
    expect(products).toEqual([
      { name: 'Cotton Panjabi', sku: 'PJ-001', price: 1450, stock_quantity: 12, category: 'Panjabi', description: 'Soft cotton, sizes M-XL' },
      { name: 'Jamdani Saree', sku: 'SR-104', price: 5200, stock_quantity: 3, category: 'Saree', description: 'Handwoven' },
    ]);
  });

  it('accepts any column order and defaults stock to 0', () => {
    const { products } = csvToProducts('Price,SKU,Name\n99.5,A1,Cap\n');
    expect(products).toEqual([{ name: 'Cap', sku: 'A1', price: 99.5, stock_quantity: 0, category: null, description: null }]);
  });

  it('reports missing required columns', () => {
    expect(csvToProducts('name,price\nCap,10\n')).toEqual({ products: [], errors: ['Missing column(s): sku'] });
  });

  it('skips bad rows with a reason and keeps the good ones', () => {
    const { products, errors } = csvToProducts('name,sku,price,stock\nOk,A,10,1\n,B,10,1\nBad,C,0,1\nNeg,D,5,-1\nDup,A,5,1\n');
    expect(products.map((p) => p.sku)).toEqual(['A']);
    expect(errors).toEqual([
      'Row 3: name is required',
      'Row 4: price must be greater than 0',
      'Row 5: stock must be 0 or more (whole number)',
      'Row 6: duplicate sku "A"',
    ]);
  });
});
