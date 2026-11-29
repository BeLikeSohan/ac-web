import {
  BOT_PERSONA_MAX_LENGTH,
  createStoreSchema,
  updateStoreSchema,
} from './store.dto';

describe('store DTOs: bot personality', () => {
  it('create accepts each tone preset and leaves tone optional', () => {
    for (const tone of [
      'friendly',
      'casual',
      'formal',
      'professional',
      'playful',
    ]) {
      expect(
        createStoreSchema.safeParse({ name: 'Shop', bot_tone: tone }).success,
      ).toBe(true);
    }
    const res = createStoreSchema.parse({ name: 'Shop' });
    expect(res.bot_tone).toBeUndefined();
  });

  it('rejects an unknown tone', () => {
    expect(
      createStoreSchema.safeParse({ name: 'Shop', bot_tone: 'rude' }).success,
    ).toBe(false);
    expect(updateStoreSchema.safeParse({ bot_tone: 'Friendly' }).success).toBe(
      false,
    );
    expect(updateStoreSchema.safeParse({ bot_tone: null }).success).toBe(false);
  });

  it('update accepts tone alone, persona alone, or persona null', () => {
    expect(updateStoreSchema.parse({ bot_tone: 'formal' })).toEqual({
      bot_tone: 'formal',
    });
    expect(
      updateStoreSchema.parse({ bot_persona: '  Hi, I am Mitu  ' }),
    ).toEqual({ bot_persona: 'Hi, I am Mitu' });
    expect(updateStoreSchema.safeParse({ bot_persona: null }).success).toBe(
      true,
    );
  });

  it('enforces the persona max length after trimming', () => {
    const max = 'a'.repeat(BOT_PERSONA_MAX_LENGTH);
    expect(updateStoreSchema.safeParse({ bot_persona: max }).success).toBe(
      true,
    );
    expect(
      updateStoreSchema.safeParse({ bot_persona: `  ${max}  ` }).success,
    ).toBe(true);
    expect(
      updateStoreSchema.safeParse({ bot_persona: `${max}a` }).success,
    ).toBe(false);
    expect(
      createStoreSchema.safeParse({ name: 'Shop', bot_persona: `${max}a` })
        .success,
    ).toBe(false);
  });

  it('empty patch is still rejected', () => {
    expect(updateStoreSchema.safeParse({}).success).toBe(false);
  });
});
