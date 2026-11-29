import { session } from './session';

const BASE_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

interface Issue {
  path?: (string | number)[];
  message?: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Backend errors look like { error: { code, message, details? } }; details are zod issues. */
function messageFrom(body: unknown, status: number): { message: string; code?: string; details?: unknown } {
  const err = (body as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
  if (!err) return { message: `Request failed (${status})` };
  const issues = Array.isArray(err.details) ? (err.details as Issue[]) : [];
  const first = issues[0];
  const message = first?.message
    ? `${first.path?.length ? `${first.path.join('.')}: ` : ''}${first.message}`
    : (err.message ?? `Request failed (${status})`);
  return { message, code: err.code, details: err.details };
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

export async function api<T>(path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  const token = session.getToken();
  const headers: Record<string, string> = {};
  // FormData (file uploads) sets its own multipart Content-Type with the boundary.
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError('Cannot reach the server. Please check your connection.', 0);
  }

  const parsed: unknown = res.status === 204 ? null : await res.json().catch(() => null);

  if (!res.ok) {
    // A 401 while holding a token means the session expired. Without a token
    // (e.g. wrong password on /login) it is just an error to show.
    if (res.status === 401 && token) {
      session.clear();
      window.location.assign('/login');
    }
    const { message, code, details } = messageFrom(parsed, res.status);
    throw new ApiError(message, res.status, code, details);
  }
  return parsed as T;
}
