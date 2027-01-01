export type CourseTheme = 'amber' | 'emerald' | 'indigo' | 'default';
export type CourseStatus = 'active' | 'done' | 'wip';

export interface CourseModuleItem {
  slug: string;
  title: string;
  subtitle?: string;
  filePath: string;
  visible: boolean;
}

export interface CourseSection {
  title: string;
  items: CourseModuleItem[];
  subsections?: CourseSection[];
}

export interface CourseMeta {
  slug: string;
  code: string;
  title: string;
  description: string;
  pathLabel: string;
  status: CourseStatus;
  statusLabel: string;
  theme: CourseTheme;
  sections: CourseSection[];
  drafts: CourseModuleItem[];
}
