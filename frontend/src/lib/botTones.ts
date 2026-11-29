/** Must match BOT_TONES in backend/src/db/schema.ts. */
export const BOT_TONES = ['friendly', 'casual', 'formal', 'professional', 'playful'] as const;
export type BotTone = (typeof BOT_TONES)[number];

/** Must match BOT_PERSONA_MAX_LENGTH in backend/src/modules/stores/dto/store.dto.ts. */
export const BOT_PERSONA_MAX_LENGTH = 1000;

export const DEFAULT_BOT_TONE: BotTone = 'friendly';

export interface ToneOption {
  label: string;
  description: string;
  /** Static example reply to "Do you have the blue panjabi?" (illustration only, no AI call). */
  sample: string;
}

export const TONE_OPTIONS: Record<BotTone, ToneOption> = {
  friendly: {
    label: 'Friendly',
    description: 'Warm and helpful, like a kind shopkeeper.',
    sample: 'Hi! Yes, we have the Blue Panjabi for 1,200 BDT, and sizes M and L are in stock 😊 Want me to set one aside for you?',
  },
  casual: {
    label: 'Casual',
    description: 'Relaxed and chatty, like texting a friend.',
    sample: 'Yep, got it! Blue Panjabi, 1,200 BDT, M and L left. Want one?',
  },
  formal: {
    label: 'Formal',
    description: 'Polite and respectful, no slang or emojis.',
    sample: 'Good afternoon. Yes, the Blue Panjabi is available for 1,200 BDT in sizes M and L. Would you like to place an order?',
  },
  professional: {
    label: 'Professional',
    description: 'Clear and efficient, straight to the point.',
    sample: 'Blue Panjabi: 1,200 BDT. In stock: sizes M and L. Reply with your size to order.',
  },
  playful: {
    label: 'Playful',
    description: 'Cheerful and upbeat, with light humour.',
    sample: 'Ooh, great pick! 🎉 The Blue Panjabi is here for 1,200 BDT, in M and L. Shall I wrap one up for you? 🛍️',
  },
};
