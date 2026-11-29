import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { BOT_PERSONA_MAX_LENGTH, BOT_TONES, DEFAULT_BOT_TONE, TONE_OPTIONS, type BotTone } from '../lib/botTones';
import { botPersonalitySchema, type BotPersonalityValues } from '../lib/schemas';

const PERSONA_EXAMPLE =
  'Your name is Mitu. Greet customers with "Assalamu alaikum". Use one emoji at most. Always mention free delivery inside Dhaka.';

interface Props {
  tone?: BotTone | null;
  persona: string | null;
  saving?: boolean;
  onSave: (values: BotPersonalityValues) => void;
}

export function BotPersonalityCard({ tone, persona, saving = false, onSave }: Props) {
  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isDirty },
  } = useForm<BotPersonalityValues>({
    resolver: zodResolver(botPersonalitySchema),
    defaultValues: { bot_tone: tone ?? DEFAULT_BOT_TONE, bot_persona: persona ?? '' },
  });
  // After a save the parent passes the stored values back: make them the new baseline.
  useEffect(() => {
    reset({ bot_tone: tone ?? DEFAULT_BOT_TONE, bot_persona: persona ?? '' });
  }, [tone, persona, reset]);
  const selected = watch('bot_tone');
  const length = watch('bot_persona').length;
  const tooLong = length > BOT_PERSONA_MAX_LENGTH;

  return (
    <form onSubmit={handleSubmit(onSave)} noValidate className="card !p-0">
      <div className="border-b border-slate-200 px-6 py-4">
        <h2 className="card-title">Bot personality</h2>
        <p className="card-subtitle">Choose how your bot sounds. It always answers from your catalog and in the customer's language.</p>
      </div>
      <div className="space-y-6 p-6">
        <fieldset>
          <legend className="label">Tone</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {BOT_TONES.map((t) => {
              const opt = TONE_OPTIONS[t];
              const active = selected === t;
              return (
                <label
                  key={t}
                  className={`flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-brand-500 ${
                    active ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 bg-surface hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <input type="radio" value={t} className="mt-0.5 accent-brand-600" {...register('bot_tone')} />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">
                      {opt.label}
                      {t === DEFAULT_BOT_TONE && <span className="ml-1.5 text-xs font-normal text-slate-500">(default)</span>}
                    </span>
                    <span className="mt-0.5 block text-sm text-slate-500">{opt.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {selected && (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3" data-testid="tone-preview">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Example reply to "Do you have the blue panjabi?"</p>
              <p className="mt-1.5 text-sm text-slate-700">{TONE_OPTIONS[selected].sample}</p>
              <p className="mt-1.5 text-xs text-slate-400">Illustration only. Real replies use your own products and prices.</p>
            </div>
          )}
        </fieldset>

        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="bot_persona" className="label">
              Custom personality
            </label>
            <span className={`text-xs tabular-nums ${tooLong ? 'text-red-600 dark:text-red-700' : 'text-slate-500'}`} data-testid="persona-counter">
              {length} / {BOT_PERSONA_MAX_LENGTH}
            </span>
          </div>
          <textarea
            id="bot_persona"
            rows={5}
            className={`input resize-y py-2.5 leading-relaxed ${errors.bot_persona ? '!border-red-500 focus:!ring-red-500/15' : ''}`}
            placeholder={PERSONA_EXAMPLE}
            aria-invalid={errors.bot_persona ? true : undefined}
            {...register('bot_persona')}
          />
          <p className="helper">
            Optional: a bot name, greeting style or emoji use. Put facts about your shop in Shop info. This only shapes the wording; the bot still only mentions products and prices from your catalog.
          </p>
          {errors.bot_persona && (
            <p className="field-error" role="alert">
              {errors.bot_persona.message}
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center justify-end gap-3 rounded-b-xl border-t border-slate-200 bg-slate-50/60 px-6 py-3">
        {isDirty && <span className="text-sm text-slate-500">Unsaved changes</span>}
        <button type="submit" className="btn-primary" disabled={saving || !isDirty}>
          {saving ? 'Saving…' : 'Save personality'}
        </button>
      </div>
    </form>
  );
}
