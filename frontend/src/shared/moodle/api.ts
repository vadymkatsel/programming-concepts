import { ApiError, apiFetch } from '@/shared/lib/api';
import type { components } from '@/shared/lib/api-types';

export type MoodleTokenStatusResponse = components['schemas']['MoodleTokenStatusResponse'];
export type MoodleTokenVerifyResponse = components['schemas']['MoodleTokenVerifyResponse'];
export type MoodleTokenSaveRequest = components['schemas']['MoodleTokenSaveRequest'];
export type MoodleTokenSaveResponse = components['schemas']['MoodleTokenSaveResponse'];
export type MoodleCourseItem = components['schemas']['MoodleCourseItem'];
export type MoodleCourseListResponse = components['schemas']['MoodleCourseListResponse'];
export type MoodleAssignmentItem = components['schemas']['MoodleAssignmentItem'];
export type MoodleAssignmentListResponse = components['schemas']['MoodleAssignmentListResponse'];

export const MOODLE_BASE_URL = 'https://teaching.kse.org.ua';

export const MOODLE_LAUNCH_COMMAND =
  "location.href = '/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=12345&urlscheme=moodlemobile'";

export interface ParsedMoodleToken {
  token: string;
  extractedFromLaunchUri: boolean;
  invalidLaunchUri?: boolean;
}

function tryExtractFromDecoded(decoded: string): string | null {
  if (!decoded.includes(':::')) return null;
  const parts = decoded.split(':::');
  const wsToken = parts[1]?.trim();
  return wsToken && wsToken.length >= 8 ? wsToken : null;
}

function tryDecodeBase64(raw: string): string | null {
  let candidate = raw.trim();
  if (candidate.includes('%')) {
    try {
      candidate = decodeURIComponent(candidate);
    } catch {
      return null;
    }
  }
  const normalizedB64 = candidate.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/=]+$/.test(normalizedB64)) return null;
  try {
    const padLen = (4 - (normalizedB64.length % 4)) % 4;
    return atob(normalizedB64 + '='.repeat(padLen));
  } catch {
    return null;
  }
}

/**
 * Pure client-side helper that extracts the 32-char wstoken from any Moodle Mobile launch format:
 * - `location: moodlemobile://token=<BASE64>` or `moodlemobile://token=<BASE64>`
 * - `token=<BASE64>`
 * - bare `<BASE64>` encoding `signature:::wstoken:::privatetoken`
 * - already-decoded `signature:::wstoken:::privatetoken`
 * - plain `wstoken`
 * Discards signature and privatetoken strictly in the browser before sending anything to API.
 */
export function parseMoodleTokenInput(raw: string): ParsedMoodleToken {
  const cleaned = raw.trim().replace(/^location:\s*/i, '').trim();
  if (!cleaned) {
    return { token: '', extractedFromLaunchUri: false };
  }

  // 1. Already-decoded `signature:::wstoken:::privatetoken`
  const directDecoded = tryExtractFromDecoded(cleaned);
  if (directDecoded) {
    return { token: directDecoded, extractedFromLaunchUri: true };
  }

  // 2. Full URI (`moodlemobile://token=<BASE64>`) or prefixed `token=<BASE64>`
  const uriMatch = cleaned.match(/(?:^[a-z0-9]+:\/\/|^)token=([^\s&#]+)/i);
  if (uriMatch?.[1]) {
    const decoded = tryDecodeBase64(uriMatch[1]);
    const extracted = decoded ? tryExtractFromDecoded(decoded) : null;
    if (extracted) {
      return { token: extracted, extractedFromLaunchUri: true };
    }
    return { token: '', extractedFromLaunchUri: false, invalidLaunchUri: true };
  }

  // Reject malformed launch URIs / payloads so raw URIs or privatetokens never leave the browser.
  if (cleaned.includes('://') || cleaned.includes(':::') || /(?:^|\/)launch\.php/i.test(cleaned)) {
    return { token: '', extractedFromLaunchUri: false, invalidLaunchUri: true };
  }

  // 3. Bare Base64 string encoding `signature:::wstoken:::privatetoken`
  if (cleaned.length >= 20) {
    const decoded = tryDecodeBase64(cleaned);
    const extracted = decoded ? tryExtractFromDecoded(decoded) : null;
    if (extracted) {
      return { token: extracted, extractedFromLaunchUri: true };
    }
  }

  // 4. Plain wstoken
  return { token: cleaned, extractedFromLaunchUri: false };
}

export function validateMoodleTokenInput(rawInput: string): {
  token: string | null;
  extractedFromLaunchUri: boolean;
  error: string | null;
} {
  const { token, extractedFromLaunchUri, invalidLaunchUri } = parseMoodleTokenInput(rawInput);
  if (invalidLaunchUri) {
    return {
      token: null,
      extractedFromLaunchUri: false,
      error:
        'Не вдалося витягти токен із цього посилання — скопіюй повний рядок moodlemobile://token=... або сам 32-символьний токен.',
    };
  }
  if (token.length < 8) {
    return {
      token: null,
      extractedFromLaunchUri: false,
      error: 'Введи коректний wstoken або moodlemobile://token=... (щонайменше 8 символів).',
    };
  }
  return { token, extractedFromLaunchUri, error: null };
}

export function fetchMoodleTokenStatus(): Promise<MoodleTokenStatusResponse> {
  return apiFetch<MoodleTokenStatusResponse>('/api/v1/grading/token/status');
}

export function verifyMoodleToken(sessionToken?: string | null): Promise<MoodleTokenVerifyResponse> {
  return apiFetch<MoodleTokenVerifyResponse>('/api/v1/grading/token/verify', {
    method: 'POST',
    moodleToken: sessionToken,
  });
}

export function saveMoodleToken(body: MoodleTokenSaveRequest): Promise<MoodleTokenSaveResponse> {
  return apiFetch<MoodleTokenSaveResponse>('/api/v1/grading/token', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function deleteMoodleToken(): Promise<void> {
  return apiFetch<void>('/api/v1/grading/token', {
    method: 'DELETE',
  });
}

export function fetchMoodleCourses(sessionToken?: string | null): Promise<MoodleCourseListResponse> {
  return apiFetch<MoodleCourseListResponse>('/api/v1/grading/moodle/courses', {
    moodleToken: sessionToken,
  });
}

export function fetchMoodleCourseAssignments(
  courseId: number,
  sessionToken?: string | null,
): Promise<MoodleAssignmentListResponse> {
  return apiFetch<MoodleAssignmentListResponse>(
    `/api/v1/grading/moodle/courses/${courseId}/assignments`,
    { moodleToken: sessionToken },
  );
}

export function formatMoodleError(err: unknown): string {
  if (err instanceof ApiError) {
    const moodleCode = String(err.details?.moodle_errorcode ?? '').toLowerCase();
    if (moodleCode === 'invalidtoken' || err.message.toLowerCase().includes('invalid token')) {
      return 'Токен Moodle недійсний або протермінований. Потрібен 32-символьний Web Services токен (wstoken), не Personal access token із Moodle 5.3.';
    }
    if (moodleCode === 'accessexception') {
      return 'У цього Web Services токена недостатньо прав для запиту.';
    }
    if (err.code === 'MOODLE_TOKEN_REQUIRED') {
      return 'Потрібен токен Moodle. Підключи його на сесію або збережи у профілі.';
    }
    if (err.code === 'MOODLE_UPSTREAM_ERROR') {
      if (!err.message || err.message === 'Failed to communicate with Moodle API.') {
        return 'Не вдалося звʼязатися з Moodle API. Спробуй пізніше.';
      }
      return err.message;
    }
    if (err.status === 503) {
      return 'Серверне шифрування токенів ще не налаштоване — поки користуйся режимом «на сесію».';
    }
    if (err.status === 422) {
      return 'Перевір токен (мін. 8 символів) та підтверди згоду на збереження.';
    }
    if (err.status === 403) {
      return 'Інтеграція з Moodle доступна лише викладачам та адміністраторам.';
    }
    return err.message || `Помилка запиту (${err.status}).`;
  }
  return 'Не вдалося виконати запит до Moodle. Спробуй ще раз.';
}
