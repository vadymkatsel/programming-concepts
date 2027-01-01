export const LAST_MODULE_STORAGE_KEY = 'pc_last_module';

export interface LastModuleRecord {
  courseSlug: string;
  courseCode: string;
  moduleSlug: string;
  title: string;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function readLastModule(): LastModuleRecord | null {
  if (typeof window === 'undefined') return null;

  try {
    const raw = window.localStorage.getItem(LAST_MODULE_STORAGE_KEY);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    const record = parsed as Record<string, unknown>;
    if (
      !isNonEmptyString(record.courseSlug) ||
      !isNonEmptyString(record.courseCode) ||
      !isNonEmptyString(record.moduleSlug) ||
      !isNonEmptyString(record.title)
    ) {
      return null;
    }

    return {
      courseSlug: record.courseSlug,
      courseCode: record.courseCode,
      moduleSlug: record.moduleSlug,
      title: record.title,
    };
  } catch {
    return null;
  }
}

export function writeLastModule(record: LastModuleRecord): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(LAST_MODULE_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage errors (private mode, quota exceeded, etc.)
  }
}
