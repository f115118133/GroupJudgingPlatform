export interface AppConfig {
  courseName: string;
  isOpen: boolean;
  activeClass?: string;
  requireAllGroups: boolean;
  minScore: number;
  maxScore: number;
  minCommentLen: number;
}

export interface StudentInfo {
  studentId: string;
  name: string;
  className?: string;
  group: string;
  isAdmin?: boolean;
}

export interface GroupItem {
  group: string;
  isOwnGroup: boolean;
}

export interface ReviewRecord {
  score: number;
  comment: string;
  submittedAt: string;
}

export type MyReviewsMap = Record<string, ReviewRecord>;

export interface BootstrapData {
  config: AppConfig;
  student: StudentInfo;
  classes?: string[];
  selectedClass?: string;
  isClassOpen?: boolean;
  groups: GroupItem[];
  hasSubmitted: boolean;
  submittedAt: string | null;
  myReviews: MyReviewsMap;
}

export interface SubmitReviewItem {
  targetGroup: string;
  score: number;
  comment: string;
}

export interface SubmitAllReviewsData {
  hasSubmitted: boolean;
  submittedAt: string;
  myReviews: MyReviewsMap;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
}

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiErrorPayload };

export interface DraftEntry {
  score: string;
  comment: string;
}

export type DraftMap = Record<string, DraftEntry>;

export interface AdminStudentStatus {
  className?: string;
  group: string;
  studentId: string;
  name: string;
  hasSubmitted: boolean;
  submittedAt: string | null;
  reviewCount: number;
}

export interface AdminGroupReviewItem {
  reviewerId: string;
  reviewerName: string;
  reviewerGroup: string;
  score: number;
  comment: string;
  submittedAt: string;
  isAdminTest: boolean;
}

export interface AdminGroupSummary {
  className?: string;
  group: string;
  members: string[];
  reviewCount: number;
  averageScore: number | null;
  maxScore: number | null;
  minScore: number | null;
  reviews: AdminGroupReviewItem[];
}

export interface AdminDashboardStats {
  totalStudents: number;
  submittedStudents: number;
  totalGroups: number;
  totalReviews: number;
  adminTestReviews: number;
}

export interface AdminDashboardData {
  generatedAt: string;
  config: AppConfig;
  classes?: string[];
  stats: AdminDashboardStats;
  students: AdminStudentStatus[];
  groupSummaries: AdminGroupSummary[];
}
