import colors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

/*
 * Theming: every palette below is driven by CSS variables (RGB channels), so the
 * existing utility classes (bg-slate-50, text-red-700, ...) flip automatically when
 * <html> gets the `dark` class. Light values are Tailwind's; dark values are derived:
 * light shades become tinted darks and dark shades become readable lights.
 */

const hexToRgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a, b, t) => a.map((v, i) => Math.round(v * t + b[i] * (1 - t)));
const channels = (rgb) => rgb.join(' ');

// Dark-mode surface colors (page and cards).
const DARK_PAGE = hexToRgb('#0a0c12');
const DARK_SURFACE = hexToRgb('#12151d');

const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];

// Neutral gray: hand-tuned inversion so text, borders and fills keep their roles.
const SLATE_DARK = {
  50: '#0a0c12',
  100: '#1a1e28',
  200: '#252a36',
  300: '#343a49',
  400: '#5f6779',
  500: '#8b93a5',
  600: '#a6adbd',
  700: '#c8cdd8',
  800: '#e1e4ea',
  900: '#f1f3f7',
  950: '#fafafc',
};

/** Accent colors: light tints become dark tints; text shades become light. */
function darkAccent(palette) {
  const base = hexToRgb(palette['500']);
  return {
    50: mix(base, DARK_SURFACE, 0.1),
    100: mix(base, DARK_SURFACE, 0.18),
    200: mix(base, DARK_SURFACE, 0.3),
    300: mix(base, DARK_SURFACE, 0.45),
    400: hexToRgb(palette['400']),
    500: hexToRgb(palette['500']),
    // 600 stays saturated: it is used as a solid fill behind white text.
    600: hexToRgb(palette['600']),
    700: hexToRgb(palette['300']),
    800: hexToRgb(palette['200']),
    900: hexToRgb(palette['100']),
    950: hexToRgb(palette['50']),
  };
}

const brand = {
  50: '#eef2ff',
  100: '#e0e7ff',
  200: '#c7d2fe',
  300: '#a5b4fc',
  400: '#818cf8',
  500: '#6366f1',
  600: '#4f46e5',
  700: '#4338ca',
  800: '#3730a3',
  900: '#312e81',
  950: '#1e1b4b',
};

const ACCENTS = {
  brand,
  red: colors.red,
  amber: colors.amber,
  emerald: colors.emerald,
  blue: colors.blue,
  sky: colors.sky,
  violet: colors.violet,
};

function buildVars() {
  const light = { '--c-surface': '255 255 255', '--c-page': channels(hexToRgb(colors.slate['50'])) };
  const dark = { '--c-surface': channels(DARK_SURFACE), '--c-page': channels(DARK_PAGE) };
  for (const s of SHADES) {
    light[`--c-slate-${s}`] = channels(hexToRgb(colors.slate[s]));
    dark[`--c-slate-${s}`] = channels(hexToRgb(SLATE_DARK[s]));
  }
  for (const [name, palette] of Object.entries(ACCENTS)) {
    const d = darkAccent(palette);
    for (const s of SHADES) {
      light[`--c-${name}-${s}`] = channels(hexToRgb(palette[s]));
      dark[`--c-${name}-${s}`] = channels(d[s]);
    }
  }
  return { light, dark };
}

const varPalette = (name) => Object.fromEntries(SHADES.map((s) => [s, `rgb(var(--c-${name}-${s}) / <alpha-value>)`]));

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '"Hind Siliguri"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        surface: 'rgb(var(--c-surface) / <alpha-value>)',
        page: 'rgb(var(--c-page) / <alpha-value>)',
        slate: varPalette('slate'),
        ...Object.fromEntries(Object.keys(ACCENTS).map((n) => [n, varPalette(n)])),
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(15 23 42 / 0.04), 0 1px 3px 0 rgb(15 23 42 / 0.04)',
        pop: '0 10px 30px -10px rgb(15 23 42 / 0.25), 0 4px 10px -6px rgb(15 23 42 / 0.15)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-in': { from: { transform: 'translateX(100%)' }, to: { transform: 'translateX(0)' } },
        'pop-in': { from: { opacity: '0', transform: 'scale(0.96)' }, to: { opacity: '1', transform: 'scale(1)' } },
        'rise-in': { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'slide-in': 'slide-in 220ms cubic-bezier(0.32, 0.72, 0, 1)',
        'pop-in': 'pop-in 150ms ease-out',
        'rise-in': 'rise-in 200ms ease-out',
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      const { light, dark } = buildVars();
      addBase({ ':root': { ...light, 'color-scheme': 'light' }, '.dark': { ...dark, 'color-scheme': 'dark' } });
    }),
  ],
};
