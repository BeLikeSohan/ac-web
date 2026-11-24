import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThemeToggle } from '../components/Brand';
import { initTheme } from '../lib/theme';

describe('theme toggle', () => {
  beforeEach(() => document.documentElement.classList.remove('dark'));

  it('switches between light and dark and remembers the choice', async () => {
    initTheme();
    render(<ThemeToggle />);
    expect(document.documentElement).not.toHaveClass('dark');

    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem('astro.theme')).toBe('dark');

    await userEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(document.documentElement).not.toHaveClass('dark');
    expect(localStorage.getItem('astro.theme')).toBe('light');
  });

  it('applies a saved dark preference on start', () => {
    localStorage.setItem('astro.theme', 'dark');
    initTheme();
    expect(document.documentElement).toHaveClass('dark');
  });
});
