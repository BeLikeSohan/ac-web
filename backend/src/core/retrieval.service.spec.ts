import { searchTokens } from './retrieval.service';

describe('searchTokens', () => {
  it('keeps product words and drops filler', () => {
    expect(searchTokens('I am looking for polo shirts')).toEqual([
      'polo',
      'shirt',
    ]);
    expect(searchTokens('do you have anything?')).toEqual([]);
  });

  it('normalises hyphens and plurals', () => {
    expect(searchTokens('T-Shirts')).toEqual(['tshirt']);
    expect(searchTokens('dresses watches panties shoes')).toEqual([
      'dress',
      'watch',
      'panty',
      'shoe',
    ]);
  });

  it('handles Banglish and Bangla filler', () => {
    expect(searchTokens('panjabi ache? dam koto')).toEqual(['panjabi']);
    expect(searchTokens('শাড়ি আছে কি')).toEqual(['শাড়ি']);
  });
});
