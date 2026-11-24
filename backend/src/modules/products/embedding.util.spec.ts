import { buildEmbeddingText } from './embedding.util';

describe('buildEmbeddingText', () => {
  it('combines name, category, description, attributes and tags', () => {
    const text = buildEmbeddingText({
      name: 'Cotton Panjabi',
      category: 'panjabi',
      description: 'Soft and light.',
      attributes: {
        sizes: ['S', 'M', 'L'],
        colors: ['black', 'maroon'],
        fabric: 'cotton',
        tags: ['panjabi', 'punjabi', 'পাঞ্জাবি'],
      },
    });
    expect(text).toBe(
      'Cotton Panjabi. Category: panjabi. Soft and light. Sizes: S, M, L. ' +
        'Colors: black, maroon. Fabric: cotton. Tags: panjabi, punjabi, পাঞ্জাবি.',
    );
  });

  it('copes with missing fields, numbers, booleans and comma-separated tags', () => {
    expect(
      buildEmbeddingText({
        name: 'Saree',
        attributes: { blouse_piece: true, length_m: 6.3, tags: 'sari, শাড়ি' },
      }),
    ).toBe('Saree. Blouse piece: yes. Length m: 6.3. Tags: sari, শাড়ি.');
    expect(buildEmbeddingText({ name: 'Bare', attributes: null })).toBe(
      'Bare.',
    );
  });

  it('is deterministic', () => {
    const p = { name: 'X', attributes: { a: 'b' } };
    expect(buildEmbeddingText(p)).toBe(buildEmbeddingText({ ...p }));
  });
});
