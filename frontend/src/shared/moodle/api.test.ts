import { describe, expect, it } from 'vitest';
import { ApiError } from '@/shared/lib/api';
import { formatMoodleError, parseMoodleTokenInput } from './api';

const VALID_WS_TOKEN = '0123456789abcdef0123456789abcdef';

function encodePayload(payload: string): string {
  return btoa(payload);
}

describe('parseMoodleTokenInput', () => {
  it('returns empty result for empty or whitespace input', () => {
    expect(parseMoodleTokenInput('')).toEqual({
      token: '',
      extractedFromLaunchUri: false,
    });
    expect(parseMoodleTokenInput('   \t\n  ')).toEqual({
      token: '',
      extractedFromLaunchUri: false,
    });
    expect(parseMoodleTokenInput('location:   ')).toEqual({
      token: '',
      extractedFromLaunchUri: false,
    });
  });

  it('keeps a plain 32-char hex wstoken unchanged', () => {
    expect(parseMoodleTokenInput(VALID_WS_TOKEN)).toEqual({
      token: VALID_WS_TOKEN,
      extractedFromLaunchUri: false,
    });
    expect(parseMoodleTokenInput(`  ${VALID_WS_TOKEN}\n`)).toEqual({
      token: VALID_WS_TOKEN,
      extractedFromLaunchUri: false,
    });
  });

  it('extracts wstoken from moodlemobile://token=<base64> launch URI', () => {
    const b64 = encodePayload(`signature123:::${VALID_WS_TOKEN}:::private456`);
    expect(parseMoodleTokenInput(`moodlemobile://token=${b64}`)).toEqual({
      token: VALID_WS_TOKEN,
      extractedFromLaunchUri: true,
    });
    expect(parseMoodleTokenInput(`Location: moodlemobile://token=${b64}`)).toEqual({
      token: VALID_WS_TOKEN,
      extractedFromLaunchUri: true,
    });
  });

  it('extracts wstoken from URL-encoded and URL-safe base64 launch URIs', () => {
    const payload = `sig+/=123:::${VALID_WS_TOKEN}:::priv+/=456`;
    const standardB64 = encodePayload(payload);
    const urlEncodedB64 = encodeURIComponent(standardB64);
    expect(parseMoodleTokenInput(`moodlemobile://token=${urlEncodedB64}`)).toEqual({
      token: VALID_WS_TOKEN,
      extractedFromLaunchUri: true,
    });

    const urlSafeUnpadded = standardB64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(parseMoodleTokenInput(`moodlemobile://token=${urlSafeUnpadded}`)).toEqual({
      token: VALID_WS_TOKEN,
      extractedFromLaunchUri: true,
    });
  });

  it('extracts wstoken from bare token=<base64>, bare base64, and decoded ::: payload', () => {
    const decoded = `sig:::${VALID_WS_TOKEN}:::priv`;
    const b64 = encodePayload(decoded);

    expect(parseMoodleTokenInput(`token=${b64}`)).toEqual({
      token: VALID_WS_TOKEN,
      extractedFromLaunchUri: true,
    });
    expect(parseMoodleTokenInput(b64)).toEqual({
      token: VALID_WS_TOKEN,
      extractedFromLaunchUri: true,
    });
    expect(parseMoodleTokenInput(decoded)).toEqual({
      token: VALID_WS_TOKEN,
      extractedFromLaunchUri: true,
    });
  });

  it('flags invalid launch URIs and malformed payloads', () => {
    const invalidInputs = [
      'moodlemobile://token=INVALID',
      'moodlemobile://token=%E0%A4%A',
      'token=BAD',
      '/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=12345',
      'launch.php?service=moodle_mobile_app',
      'sig:::short:::priv',
      'broken:::payload',
      'https://teaching.kse.org.ua/my/',
    ];

    for (const input of invalidInputs) {
      expect(parseMoodleTokenInput(input), `input: ${input}`).toEqual({
        token: '',
        extractedFromLaunchUri: false,
        invalidLaunchUri: true,
      });
    }
  });

  it('rejects valid base64 that does not encode a valid ::: wstoken tuple inside token=', () => {
    const b64 = encodePayload('just-some-random-text-without-delimiters');
    expect(parseMoodleTokenInput(`moodlemobile://token=${b64}`)).toEqual({
      token: '',
      extractedFromLaunchUri: false,
      invalidLaunchUri: true,
    });
  });
});

describe('formatMoodleError', () => {
  it('maps invalidtoken errorcode and message variants', () => {
    const byCode = new ApiError(401, 'MOODLE_API_ERROR', 'Upstream failed', {
      moodle_errorcode: 'InvalidToken',
    });
    expect(formatMoodleError(byCode)).toContain('Токен Moodle недійсний або протермінований');

    const byMessage = new ApiError(401, 'MOODLE_API_ERROR', 'Invalid token - token not found');
    expect(formatMoodleError(byMessage)).toContain('Токен Moodle недійсний або протермінований');
  });

  it('maps accessexception and known application error codes', () => {
    const accessErr = new ApiError(403, 'MOODLE_API_ERROR', 'Denied', {
      moodle_errorcode: 'accessexception',
    });
    expect(formatMoodleError(accessErr)).toBe(
      'У цього Web Services токена недостатньо прав для запиту.',
    );

    const missingToken = new ApiError(401, 'MOODLE_TOKEN_REQUIRED', 'Missing');
    expect(formatMoodleError(missingToken)).toBe(
      'Потрібен токен Moodle. Підключи його на сесію або збережи у профілі.',
    );

    const defaultUpstream = new ApiError(
      502,
      'MOODLE_UPSTREAM_ERROR',
      'Failed to communicate with Moodle API.',
    );
    expect(formatMoodleError(defaultUpstream)).toBe(
      'Не вдалося звʼязатися з Moodle API. Спробуй пізніше.',
    );

    const customUpstream = new ApiError(502, 'MOODLE_UPSTREAM_ERROR', 'Таймаут відповіді Moodle.');
    expect(formatMoodleError(customUpstream)).toBe('Таймаут відповіді Moodle.');
  });

  it('maps HTTP statuses 503, 422, 403 and falls back for unknown ApiError', () => {
    expect(formatMoodleError(new ApiError(503, 'ERR', 'Unavailable'))).toContain(
      'Серверне шифрування токенів ще не налаштоване',
    );
    expect(formatMoodleError(new ApiError(422, 'ERR', 'Unprocessable'))).toContain(
      'Перевір токен (мін. 8 символів)',
    );
    expect(formatMoodleError(new ApiError(403, 'ERR', 'Forbidden'))).toBe(
      'Інтеграція з Moodle доступна лише викладачам та адміністраторам.',
    );
    expect(formatMoodleError(new ApiError(500, 'ERR', 'Custom boom'))).toBe('Custom boom');
    expect(formatMoodleError(new ApiError(500, 'ERR', ''))).toBe('Помилка запиту (500).');
  });

  it('returns generic Ukrainian fallback for non-ApiError values', () => {
    const expected = 'Не вдалося виконати запит до Moodle. Спробуй ще раз.';
    expect(formatMoodleError(new Error('boom'))).toBe(expected);
    expect(formatMoodleError('raw string')).toBe(expected);
    expect(formatMoodleError(null)).toBe(expected);
  });
});
