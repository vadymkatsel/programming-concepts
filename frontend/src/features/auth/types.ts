export type UserRole = 'student' | 'teacher' | 'superadmin';

export interface AuthTeacher {
  id: string;
  full_name: string;
}

export interface AuthGroup {
  id: string;
  name: string;
  stream_id: string;
  content_slug: string | null;
  is_archived: boolean;
  teachers: AuthTeacher[];
}

export interface AuthTeacherGroup {
  id: string;
  name: string;
  stream_id: string;
  content_slug: string | null;
  is_archived?: boolean;
}

export interface AuthMe {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  role: UserRole;
  group: AuthGroup | null;
  teacher_groups: AuthTeacherGroup[];
  has_group: boolean;
  has_active_group: boolean;
}
