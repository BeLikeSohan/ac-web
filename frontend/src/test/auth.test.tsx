import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '../components/ProtectedRoute';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { LoginPage } from '../pages/LoginPage';

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<ProtectedRoute />}>
                <Route path="/app" element={<div>Dashboard home</div>} />
              </Route>
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

describe('auth', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('login form shows validation errors and does not call the API', async () => {
    renderAt('/login');
    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Please enter a valid email')).toBeInTheDocument();
    expect(screen.getByText('Please enter your password')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('successful login stores the token and navigates to /app', async () => {
    fetchMock.mockImplementation(() =>
      jsonResponse({ token: 'jwt-123', merchant: { id: 'm1', name: 'Rina', email: 'rina@example.com' } }),
    );
    renderAt('/login');
    await userEvent.type(screen.getByLabelText('Email'), 'rina@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'secret-pass');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Dashboard home')).toBeInTheDocument();
    expect(localStorage.getItem('astro.token')).toBe('jwt-123');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/auth\/login$/);
    expect(JSON.parse(init.body as string)).toEqual({ email: 'rina@example.com', password: 'secret-pass' });
  });

  it('shows the server error when login fails', async () => {
    fetchMock.mockImplementation(() =>
      jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } }, 401),
    );
    renderAt('/login');
    await userEvent.type(screen.getByLabelText('Email'), 'rina@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Invalid email or password')).toBeInTheDocument();
    expect(localStorage.getItem('astro.token')).toBeNull();
  });

  it('ProtectedRoute redirects to /login when logged out', async () => {
    renderAt('/app');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.queryByText('Dashboard home')).not.toBeInTheDocument();
  });

  it('ProtectedRoute lets a stored session through', async () => {
    localStorage.setItem('astro.token', 'jwt-abc');
    fetchMock.mockImplementation(() => jsonResponse({ id: 'm1', name: 'Rina', email: 'rina@example.com' }));
    renderAt('/app');
    await waitFor(() => expect(screen.getByText('Dashboard home')).toBeInTheDocument());
  });
});
