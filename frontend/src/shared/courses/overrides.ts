import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/shared/lib/api';
import type { components } from '@/shared/lib/api-types';
import type { CourseMeta, CourseModuleItem, CourseSection } from './types';

export type CourseModuleOverride = components['schemas']['CourseModuleOverrideResponse'];
export type CourseModuleListResponse = components['schemas']['CourseModuleListResponse'];
export type CourseModuleOverrideInput = components['schemas']['CourseModuleOverrideInput'];
export type CourseModuleReorderRequest = components['schemas']['CourseModuleReorderRequest'];

export const courseModuleOverridesQueryKey = (slug: string) =>
  ['course-module-overrides', slug] as const;

export async function fetchCourseModuleOverrides(
  slug: string,
  options?: { fresh?: boolean },
): Promise<CourseModuleOverride[]> {
  const qs = options?.fresh ? '?fresh=true' : '';
  const data = await apiFetch<CourseModuleListResponse>(
    `/api/v1/courses/${encodeURIComponent(slug)}/modules${qs}`,
    { skipAuth: true },
  );
  return data.overrides;
}

export function useCourseModuleOverrides(slug: string | undefined) {
  return useQuery({
    queryKey: courseModuleOverridesQueryKey(slug ?? ''),
    queryFn: () => fetchCourseModuleOverrides(slug as string),
    enabled: Boolean(slug),
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });
}

function applyOverridesToItems(
  items: readonly CourseModuleItem[],
  overrideMap: ReadonlyMap<string, CourseModuleOverride>,
): CourseModuleItem[] {
  return items
    .map((item, originalIndex) => {
      const override = overrideMap.get(item.slug);
      return {
        item: {
          ...item,
          visible: override ? override.is_visible : item.visible,
        },
        order: override ? override.order_index : originalIndex,
        originalIndex,
      };
    })
    .sort((a, b) => a.order - b.order || a.originalIndex - b.originalIndex)
    .map((entry) => entry.item);
}

function applyOverridesToSections(
  sections: readonly CourseSection[],
  overrideMap: ReadonlyMap<string, CourseModuleOverride>,
): CourseSection[] {
  return sections.map((section) => ({
    title: section.title,
    items: applyOverridesToItems(section.items, overrideMap),
    ...(section.subsections
      ? { subsections: applyOverridesToSections(section.subsections, overrideMap) }
      : {}),
  }));
}

export function applyCourseOverrides(
  course: CourseMeta,
  overrides?: readonly CourseModuleOverride[],
): CourseMeta {
  if (!overrides || overrides.length === 0) {
    return course;
  }

  const overrideMap = new Map(overrides.map((override) => [override.slug, override]));
  const sections = applyOverridesToSections(course.sections, overrideMap);
  const transformedDrafts = applyOverridesToItems(course.drafts, overrideMap);

  const publishedDrafts = transformedDrafts.filter((draft) => draft.visible);
  const remainingDrafts = transformedDrafts.filter((draft) => !draft.visible);

  if (publishedDrafts.length > 0) {
    sections.push({
      title: 'Додаткові матеріали',
      items: publishedDrafts,
    });
  }

  return {
    ...course,
    sections,
    drafts: remainingDrafts,
  };
}
