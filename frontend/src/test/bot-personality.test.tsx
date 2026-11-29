import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BotPersonalityCard } from '../components/BotPersonalityCard';
import { BOT_PERSONA_MAX_LENGTH, BOT_TONES, TONE_OPTIONS } from '../lib/botTones';
import { botPersonalitySchema } from '../lib/schemas';

describe('bot personality schema', () => {
  it('accepts every preset and rejects unknown tones', () => {
    for (const t of BOT_TONES) expect(botPersonalitySchema.safeParse({ bot_tone: t, bot_persona: '' }).success).toBe(true);
    expect(botPersonalitySchema.safeParse({ bot_tone: 'rude', bot_persona: '' }).success).toBe(false);
  });

  it('limits the custom personality length', () => {
    const max = 'a'.repeat(BOT_PERSONA_MAX_LENGTH);
    expect(botPersonalitySchema.safeParse({ bot_tone: 'friendly', bot_persona: max }).success).toBe(true);
    expect(botPersonalitySchema.safeParse({ bot_tone: 'friendly', bot_persona: `${max}a` }).success).toBe(false);
  });
});

describe('BotPersonalityCard', () => {
  it('shows every tone with its description, defaulting to friendly', () => {
    render(<BotPersonalityCard persona={null} onSave={() => {}} />);
    for (const t of BOT_TONES) {
      expect(screen.getByRole('radio', { name: new RegExp(TONE_OPTIONS[t].label) })).toBeInTheDocument();
      expect(screen.getByText(TONE_OPTIONS[t].description)).toBeInTheDocument();
    }
    expect(screen.getByRole('radio', { name: /Friendly/ })).toBeChecked();
    expect(screen.getByTestId('tone-preview')).toHaveTextContent(TONE_OPTIONS.friendly.sample);
    expect(screen.getByRole('button', { name: 'Save personality' })).toBeDisabled();
  });

  it('updates the preview and counter, then saves tone and text', async () => {
    const onSave = vi.fn();
    render(<BotPersonalityCard tone="friendly" persona="Hi" onSave={onSave} />);
    expect(screen.getByTestId('persona-counter')).toHaveTextContent(`2 / ${BOT_PERSONA_MAX_LENGTH}`);

    await userEvent.click(screen.getByRole('radio', { name: /Formal/ }));
    expect(screen.getByTestId('tone-preview')).toHaveTextContent(TONE_OPTIONS.formal.sample);

    await userEvent.type(screen.getByLabelText('Custom personality'), ', I am Mitu');
    expect(screen.getByTestId('persona-counter')).toHaveTextContent(`13 / ${BOT_PERSONA_MAX_LENGTH}`);

    await userEvent.click(screen.getByRole('button', { name: 'Save personality' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ bot_tone: 'formal', bot_persona: 'Hi, I am Mitu' }, expect.anything()));
  });

  it('blocks saving when the text is too long', async () => {
    const onSave = vi.fn();
    render(<BotPersonalityCard tone="casual" persona={'a'.repeat(BOT_PERSONA_MAX_LENGTH)} onSave={onSave} />);
    await userEvent.type(screen.getByLabelText('Custom personality'), 'b');
    await userEvent.click(screen.getByRole('button', { name: 'Save personality' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(`under ${BOT_PERSONA_MAX_LENGTH} characters`);
    expect(onSave).not.toHaveBeenCalled();
  });
});
