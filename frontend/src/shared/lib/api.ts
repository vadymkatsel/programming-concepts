import { supabase } from './supabase';

const RAW_API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
export const API_BASE_URL = (RAW_API_URL || 'http://localhost:8000').replace(/\/+$/, '');

export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiFetchOptions extends RequestInit {
  /** Skip attaching Supabase Bearer token automatically */
  skipAuth?: boolean;
  /** Override Bearer token explicitly (avoids extra getSession call) */
  accessToken?: string | null;
  /** Optional ephemeral Moodle token sent via X-Moodle-Token (RAM only) */
  moodleToken?: string | null;
}

function resolveUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const {
    skipAuth = false,
    accessToken,
    moodleToken,
    headers: initHeaders,
    body,
    ...rest
  } = options;

  const headers = new Headers(initHeaders);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (body && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (moodleToken?.trim() && !headers.has('X-Moodle-Token')) {
    headers.set('X-Moodle-Token', moodleToken.trim());
  }

  if (!skipAuth && !headers.has('Authorization')) {
    let token = accessToken ?? null;
    if (!token && supabase) {
      const { data } = await supabase.auth.getSession();
      token = data.session?.access_token ?? null;
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let response: Response;
  try {
    response = await fetch(resolveUrl(path), {
      ...rest,
      headers,
      body,
    });
  } catch (err) {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Не вдалося підключитися до сервера. Перевірте зʼєднання або спробуйте пізніше.',
      { cause: err instanceof Error ? err.message : String(err) },
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    let code = `HTTP_${response.status}`;
    let message = `Помилка запиту (${response.status}).`;
    let details: Record<string, unknown> | undefined;

    if (isJson) {
      try {
        const payload = (await response.json()) as ApiErrorPayload;
        if (payload.error) {
          code = payload.error.code || code;
          message = payload.error.message || message;
          details = payload.error.details;
        }
      } catch {
        // Keep default HTTP error message
      }
    }

    throw new ApiError(response.status, code, message, details);
  }

  if (!isJson) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
