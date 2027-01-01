import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, apiFetchRaw, buildQuery } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildQuery', () => {
  it('returns an empty string for empty or omitted-only params', () => {
    expect(buildQuery({})).toBe('');
    expect(
      buildQuery({
        a: undefined,
        b: null,
        c: '',
      }),
    ).toBe('');
  });

  it('serializes string, number, and boolean values while omitting empty ones', () => {
    expect(
      buildQuery({
        include_archived: false,
        active: true,
        page: 2,
        limit: 0,
        q: 'python',
        empty: '',
        missing: undefined,
        unset: null,
      }),
    ).toBe('?include_archived=false&active=true&page=2&limit=0&q=python');
  });

  it('URL-encodes spaces, reserved characters, and Cyrillic text', () => {
    const qs = buildQuery({
      email: 'ivan.petrenko+test@kse.org.ua',
      q: 'Привіт світ',
      url: 'https://teaching.kse.org.ua/file?id=1&mode=raw',
    });

    expect(qs.startsWith('?')).toBe(true);
    const parsed = new URLSearchParams(qs);
    expect(parsed.get('email')).toBe('ivan.petrenko+test@kse.org.ua');
    expect(parsed.get('q')).toBe('Привіт світ');
    expect(parsed.get('url')).toBe('https://teaching.kse.org.ua/file?id=1&mode=raw');
  });
});

describe('apiFetchRaw and apiFetch', () => {
  it('uses fallbackErrorCode for 424 and non-424 non-JSON responses', async () => {
    const fallbackCode = (status: number) =>
      status === 424 ? 'MOODLE_TOKEN_REQUIRED' : 'MOODLE_UPSTREAM_ERROR';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response('missing token', {
          status: 424,
          headers: { 'content-type': 'text/plain' },
        }),
      ),
    );
    await expect(
      apiFetchRaw('/api/v1/defenses/moodle-file', {
        accessToken: 'tok',
        fallbackErrorCode: fallbackCode,
        fallbackErrorMessage: 'Не вдалося завантажити файл.',
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 424,
      code: 'MOODLE_TOKEN_REQUIRED',
      message: 'Не вдалося завантажити файл.',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response('bad gateway', {
          status: 502,
          headers: { 'content-type': 'text/html' },
        }),
      ),
    );
    await expect(
      apiFetchRaw('/api/v1/defenses/moodle-file', {
        accessToken: 'tok',
        fallbackErrorCode: fallbackCode,
        fallbackErrorMessage: 'Не вдалося завантажити файл.',
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      code: 'MOODLE_UPSTREAM_ERROR',
      message: 'Не вдалося завантажити файл.',
    });
  });

  it('parses structured JSON error envelopes and preserves details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'CONFLICT',
              message: 'Слот уже зайнято.',
              details: { slot: 3 },
            },
          }),
          { status: 409, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    try {
      await apiFetch('/api/v1/test', { accessToken: 'tok' });
      throw new Error('Expected ApiError');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as ApiError;
      expect(apiErr.status).toBe(409);
      expect(apiErr.code).toBe('CONFLICT');
      expect(apiErr.message).toBe('Слот уже зайнято.');
      expect(apiErr.details).toEqual({ slot: 3 });
    }
  });

  it('wraps network failures in ApiError(0, NETWORK_ERROR)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')));

    await expect(apiFetchRaw('/api/v1/health', { skipAuth: true })).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      code: 'NETWORK_ERROR',
      details: { cause: 'Failed to fetch' },
    });
  });

  it('returns undefined on 204 and forwards Accept: */* and FormData without Content-Type', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res204 = await apiFetch<void>('/api/v1/items/1', {
      method: 'DELETE',
      accessToken: 'jwt-123',
      moodleToken: ' moodle-abc ',
    });
    expect(res204).toBeUndefined();
    const firstHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(firstHeaders.get('Accept')).toBe('application/json');
    expect(firstHeaders.get('Authorization')).toBe('Bearer jwt-123');
    expect(firstHeaders.get('X-Moodle-Token')).toBe('moodle-abc');

    const fd = new FormData();
    fd.append('file', new Blob(['a,b'], { type: 'text/csv' }), 'roster.csv');
    await apiFetchRaw('/api/v1/upload', {
      method: 'POST',
      accessToken: 'jwt-123',
      headers: { Accept: '*/*' },
      body: fd,
    });
    const secondHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    expect(secondHeaders.get('Accept')).toBe('*/*');
    expect(secondHeaders.has('Content-Type')).toBe(false);
  });
});
