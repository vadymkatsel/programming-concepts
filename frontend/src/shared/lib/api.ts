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

export interface ApiFetchRawOptions extends ApiFetchOptions {
  /** Fallback error code when response body has no structured error.code */
  fallbackErrorCode?: string | ((status: number) => string);
  /** Fallback error message when response body has no structured error.message */
  fallbackErrorMessage?: string;
}

export function buildQuery(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function resolveUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

async function buildApiHeaders(
  options: Pick<ApiFetchOptions, 'headers' | 'body' | 'skipAuth' | 'accessToken' | 'moodleToken'>,
): Promise<Headers> {
  const { skipAuth = false, accessToken, moodleToken, headers: initHeaders, body } = options;

  const headers = new Headers(initHeaders);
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

  return headers;
}

async function parseApiErrorResponse(
  response: Response,
  fallbackErrorCode?: string | ((status: number) => string),
  fallbackErrorMessage?: string,
): Promise<ApiError> {
  let code =
    typeof fallbackErrorCode === 'function'
      ? fallbackErrorCode(response.status)
      : (fallbackErrorCode ?? `HTTP_${response.status}`);
  let message = fallbackErrorMessage ?? `Помилка запиту (${response.status}).`;
  let details: Record<string, unknown> | undefined;

  const contentType = response.headers.get('content-type') ?? '';
  const shouldAttemptJson = contentType.includes('application/json') || Boolean(fallbackErrorCode);

  if (shouldAttemptJson) {
    try {
      const payload = (await response.json()) as ApiErrorPayload;
      if (payload?.error) {
        code = payload.error.code || code;
        message = payload.error.message || message;
        details = payload.error.details;
      }
    } catch {
      // Keep default HTTP error message
    }
  }

  return new ApiError(response.status, code, message, details);
}

export async function apiFetchRaw(
  path: string,
  options: ApiFetchRawOptions = {},
): Promise<Response> {
  const {
    skipAuth,
    accessToken,
    moodleToken,
    headers: initHeaders,
    body,
    fallbackErrorCode,
    fallbackErrorMessage,
    ...rest
  } = options;

  const headers = await buildApiHeaders({ skipAuth, accessToken, moodleToken, headers: initHeaders, body });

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

  if (!response.ok) {
    throw await parseApiErrorResponse(response, fallbackErrorCode, fallbackErrorMessage);
  }

  return response;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  const response = await apiFetchRaw(path, {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
