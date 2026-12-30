import type { components } from '@/shared/lib/api-types';

type Schemas = components['schemas'];

export type DefenseSession = Schemas['DefenseSessionResponse'];
export type DefenseSessionListResponse = Schemas['DefenseSessionListResponse'];
export type DefenseSessionStatus = DefenseSession['status'];
export type DefenseSessionCreateInput = Schemas['DefenseSessionCreateRequest'];
export type DefenseSessionUpdateInput = Schemas['DefenseSessionUpdateRequest'];

export type DefenseGroupRef = Schemas['DefenseGroupRef'];
export type DefenseTeacherRef = Schemas['DefenseTeacherRef'];
export type DefenseAssignmentRef = Schemas['DefenseAssignmentRef'];

export type StudentBooking = Schemas['StudentBookingResponse'];
export type StudentBookingCreateInput = Schemas['StudentBookingCreateRequest'];
export type StudentBookingCreateResponse = Schemas['StudentBookingCreateResponse'];
export type DefenseBookingStatus = StudentBooking['status'];

export type TeacherTableRow = Schemas['TeacherTableRowResponse'];
export type TeacherSessionTable = Schemas['TeacherSessionTableResponse'];
export type TeacherRowMoodleInfo = Schemas['TeacherRowMoodleInfo'];
export type MoodleSubmissionLink = Schemas['MoodleSubmissionLink'];
export type MoodleSubmissionFile = Schemas['MoodleSubmissionFile'];
export type MoodleSyncStatus = TeacherRowMoodleInfo['sync_status'];
export type MoodleSyncSkippedItem = Schemas['MoodleSyncSkippedItem'];
export type MoodlePushRequest = Schemas['MoodlePushRequest'];
export type MoodlePushResponse = Schemas['MoodlePushResponse'];
export type MoodlePullRequest = Schemas['MoodlePullRequest'];
export type MoodlePullResponse = Schemas['MoodlePullResponse'];
export type BookingUpdateInput = Schemas['BookingUpdateRequest'];
export type ManualBookingCreateInput = Schemas['ManualBookingCreateRequest'];
export type BookingTransferInput = Schemas['BookingTransferRequest'];
export type BookingReorderInput = Schemas['BookingReorderRequest'];

/* Supporting read-only reference types (from OpenAPI schemas, no cross-feature imports) */
export type DefenseStream = Schemas['StreamResponse'];
export type DefenseStreamListResponse = Schemas['StreamListResponse'];
export type DefenseGroupOption = Schemas['GroupDetailResponse'];
export type DefenseGroupListResponse = Schemas['GroupListResponse'];
export type DefenseStreamAssignment = Schemas['StreamAssignmentResponse'];
export type DefenseStreamAssignmentListResponse = Schemas['StreamAssignmentListResponse'];
export type DefenseStudentOption = Schemas['UserAdminResponse'];
export type DefenseStudentListResponse = Schemas['UserListResponse'];
