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
      {
        name: 'Cotton Panjabi',
        sku: 'PJ-001',
        price: 1450,
        stock_quantity: 12,
        category: 'Panjabi',
        description: 'Soft cotton for everyday wear',
        attributes: { sizes: ['M', 'L', 'XL'], colors: ['White', 'Navy'], tags: ['punjabi', 'পাঞ্জাবি', 'eid'], material: 'Cotton' },
      },
      {
        name: 'Jamdani Saree',
        sku: 'SR-104',
        price: 5200,
        stock_quantity: 3,
        category: 'Saree',
        description: 'Handwoven',
        attributes: { colors: ['Red', 'Gold'], tags: ['saree', 'শাড়ি'], material: 'Muslin' },
      },
    ]);
  });

  it('accepts any column order and defaults stock to 0', () => {
    const { products } = csvToProducts('Price,SKU,Name\n99.5,A1,Cap\n');
    expect(products).toEqual([{ name: 'Cap', sku: 'A1', price: 99.5, stock_quantity: 0, category: null, description: null, attributes: null }]);
  });

  it('reads list columns with ; | or quoted commas, singular/British headers, and dedupes', () => {
    const { products } = csvToProducts(
      'name,sku,price,Size,Colour,tags,sizes\nShirt,S1,500,"S, M",Red | Blue | Red,cotton;  ; summer,M; L\n',
    );
    expect(products[0]!.attributes).toEqual({ sizes: ['S', 'M', 'L'], colors: ['Red', 'Blue'], tags: ['cotton', 'summer'] });
  });

  it('saves other columns as product details, numbers as numbers, and skips empty cells', () => {
    const { products } = csvToProducts('name,sku,price,Brand,weight_g,fabric\nShirt,S1,500,Aarong,250,\n');
    expect(products[0]!.attributes).toEqual({ brand: 'Aarong', weight_g: 250 });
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
