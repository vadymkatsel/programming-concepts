import type { components } from '@/shared/lib/api-types';

type Schemas = components['schemas'];

export type Stream = Schemas['StreamResponse'];
export type StreamListResponse = Schemas['StreamListResponse'];
export type StreamCreateInput = Schemas['StreamCreateRequest'];
export type StreamUpdateInput = Schemas['StreamUpdateRequest'];

export type StreamAssignment = Schemas['StreamAssignmentResponse'];
export type StreamAssignmentListResponse = Schemas['StreamAssignmentListResponse'];
export type StreamAssignmentCreateInput = Schemas['StreamAssignmentCreateRequest'];
export type StreamAssignmentUpdateInput = Schemas['StreamAssignmentUpdateRequest'];
export type MoodleAssignmentSyncItem = Schemas['MoodleAssignmentSyncItem'];
export type MoodleAssignmentSyncRequest = Schemas['MoodleAssignmentSyncRequest'];
export type MoodleAssignmentSyncResponse = Schemas['MoodleAssignmentSyncResponse'];

export type GroupDetail = Schemas['GroupDetailResponse'];
export type GroupListResponse = Schemas['GroupListResponse'];
export type GroupCreateInput = Schemas['GroupCreateRequest'];
export type GroupUpdateInput = Schemas['GroupUpdateRequest'];

export type GroupStudent = Schemas['GroupStudentResponse'];
export type GroupStudentListResponse = Schemas['GroupStudentListResponse'];
export type GroupStudentUpsertInput = Schemas['GroupStudentUpsertRequest'];

export type CsvImportResponse = Schemas['CsvImportResponse'];
export type MoodleRosterImportRequest = Schemas['MoodleRosterImportRequest'];
export type CsvDetectedGroup = Schemas['CsvDetectedGroup'];
export type CsvRowIssue = Schemas['CsvRowIssue'];
export type CsvRowPreview = Schemas['CsvRowPreview'];
export type CsvIssueCode = CsvRowIssue['code'];
export type CsvGroupAction = CsvDetectedGroup['action'];
export type CsvRowAction = CsvRowPreview['action'];

export type BulkDetachRequest = Schemas['BulkDetachRequest'];
export type BulkDetachResponse = Schemas['BulkDetachResponse'];

export type UserAdmin = Schemas['UserAdminResponse'];
export type UserListResponse = Schemas['UserListResponse'];
export type UserUpdateInput = Schemas['UserUpdateRequest'];

export type AllowedEmail = Schemas['AllowedEmailResponse'];
export type AllowedEmailListResponse = Schemas['AllowedEmailListResponse'];
export type AllowedEmailCreateInput = Schemas['AllowedEmailCreateRequest'];

export type AdminRole = UserAdmin['role'];
