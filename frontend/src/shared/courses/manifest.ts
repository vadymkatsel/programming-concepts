import { coursesManifest } from './manifest.generated';
import type { CourseMeta, CourseModuleItem, CourseSection } from './types';

export type { CourseMeta, CourseModuleItem, CourseSection, CourseStatus, CourseTheme } from './types';
export { coursesManifest };

const moduleFiles = import.meta.glob<string>('../../../../content/courses/**/*.md', {
  query: '?raw',
  import: 'default',
});

export function getCourseBySlug(slug: string): CourseMeta | undefined {
  return coursesManifest.find((course) => course.slug === slug);
}

export function getVisibleSections(sections: CourseSection[]): CourseSection[] {
  const result: CourseSection[] = [];
  for (const section of sections) {
    const items = section.items.filter((item) => item.visible);
    const subsections = section.subsections ? getVisibleSections(section.subsections) : undefined;
    const hasSubsections = Boolean(subsections && subsections.length > 0);
    if (items.length === 0 && !hasSubsections) {
      continue;
    }
    result.push({
      title: section.title,
      items,
      ...(hasSubsections ? { subsections } : {}),
    });
  }
  return result;
}

export function flattenCourseModules(
  course: CourseMeta,
  options?: { includeHidden?: boolean },
): CourseModuleItem[] {
  const includeHidden = options?.includeHidden ?? false;
  const result: CourseModuleItem[] = [];
  const walk = (sections: CourseSection[]) => {
    for (const section of sections) {
      for (const item of section.items) {
        if (includeHidden || item.visible) {
          result.push(item);
        }
      }
      if (section.subsections) {
        walk(section.subsections);
      }
    }
  };
  walk(course.sections);
  if (includeHidden) {
    result.push(...course.drafts);
  }
  return result;
}

export function countVisibleModules(course: CourseMeta): number {
  return flattenCourseModules(course, { includeHidden: false }).length;
}

export function findCourseModule(
  course: CourseMeta,
  moduleSlug: string,
): CourseModuleItem | undefined {
  const allModules = flattenCourseModules(course, { includeHidden: true });
  return allModules.find((item) => item.slug === moduleSlug);
}

export function getModuleLoader(
  courseSlug: string,
  moduleSlug: string,
): (() => Promise<string>) | undefined {
  const cleanModule = moduleSlug.replace(/^\/+|\/+$/g, '').replace(/\.(md|qmd)$/i, '') || 'index';
  const targetKey = `../../../../content/courses/${courseSlug}/${cleanModule}.md`;
  return moduleFiles[targetKey];
}
