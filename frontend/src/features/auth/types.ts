import type { components } from '@/shared/lib/api-types';

export type AuthTeacher = components['schemas']['TeacherSummary'];
export type AuthGroup = components['schemas']['GroupSummary'];
export type AuthTeacherGroup = AuthGroup;
export type AuthMe = components['schemas']['AuthMeResponse'];
export type UserRole = AuthMe['role'];
