export type UserRole = 'teacher' | 'parent' | 'student';

export type PaymentStatus = 'paid' | 'upcoming' | 'overdue';

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'planned';

export type HomeworkStatus = 'pending' | 'in_progress' | 'completed';

export type MaterialType = 'pdf' | 'image' | 'video' | 'presentation' | 'link' | 'other';

export type MaterialTargetType = 'student' | 'group' | 'all';

export type NotificationTriggerType =
  | 'before_due'
  | 'due_day'
  | 'overdue'
  | 'manual'
  | 'lesson'
  | 'material';

export type EmailDeliveryStatus = 'sent' | 'failed' | 'skipped' | 'not_configured';

export type InviteTargetRole = 'student' | 'parent' | 'any';

export type InviteCodeStatus = 'active' | 'used' | 'expired' | 'revoked';

export interface InviteCodeRecord {
  id: string;
  studentId: string;
  studentName?: string;
  teacherId: string;
  code: string;
  targetRole: InviteTargetRole;
  expiresAt: string;
  usedAt: string | null;
  usedByUserId: string | null;
  usedByName?: string;
  usedByRole: 'student' | 'parent' | null;
  revoked: boolean;
  status: InviteCodeStatus;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  createdAt: string;
  googleId?: string | null;
  avatarUrl?: string | null;
}

export interface AuthSession {
  token: string;
  user: PublicUser;
}

export interface StudentRecord {
  id: string;
  teacherId: string;
  teacherName?: string;
  userId: string | null;
  parentId: string | null;
  fullName: string;
  grade: string;
  subject: string;
  groupName: string;
  parentName: string;
  parentEmail: string;
  studentEmail: string;
  startDate: string;
  scheduleSummary: string;
  monthlyFee: number;
  billingCycleDays: number;
  nextPaymentDate: string;
  paymentStatus: PaymentStatus;
  daysUntilPayment: number;
  teacherNotes: string;
  progressScore: number;
  inviteCode: string;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  studentId: string;
  studentName?: string;
  subject?: string;
  parentEmail?: string;
  teacherId: string;
  amount: number;
  dueDate: string;
  paidDate: string | null;
  status: PaymentStatus;
  note: string;
  createdAt: string;
}

export interface LessonRecord {
  id: string;
  studentId: string;
  studentName?: string;
  teacherId: string;
  lessonDate: string;
  lessonTime: string;
  subject: string;
  topic: string;
  attendance: AttendanceStatus;
  notes: string;
  progressDelta: number;
  createdAt: string;
}

export interface HomeworkRecord {
  id: string;
  studentId: string;
  studentName?: string;
  teacherId: string;
  lessonId: string | null;
  title: string;
  description: string;
  dueDate: string;
  status: HomeworkStatus;
  teacherFeedback: string;
  createdAt: string;
}

export interface MaterialRecord {
  id: string;
  teacherId: string;
  title: string;
  description: string;
  subject: string;
  topic: string;
  materialType: MaterialType;
  fileUrl: string;
  originalFilename: string;
  fileSize: number;
  targetType: MaterialTargetType;
  studentId: string | null;
  studentName?: string;
  groupName: string;
  createdAt: string;
}

export interface NotificationSettings {
  id: string;
  teacherId: string;
  daysBefore: number;
  sendHour: string;
  sendOnDueDay: boolean;
  sendWhenOverdue: boolean;
  templateBefore: string;
  templateDueDay: string;
  templateOverdue: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  recipientUserId: string | null;
  recipientEmail: string;
  studentId: string | null;
  studentName?: string;
  teacherId: string;
  triggerType: NotificationTriggerType;
  title: string;
  message: string;
  channel: 'in_app' | 'email' | 'both';
  emailStatus: EmailDeliveryStatus;
  emailError: string;
  isRead: boolean;
  createdAt: string;
}

export interface ServiceConfigurationStatus {
  email: {
    provider: string;
    configured: boolean;
    fromConfigured: boolean;
    detail: string;
  };
  storage: {
    provider: string;
    configured: boolean;
    maxUploadMb: number;
    detail: string;
  };
}

export interface DashboardPayload {
  user: PublicUser;
  students: StudentRecord[];
  payments: PaymentRecord[];
  lessons: LessonRecord[];
  homework: HomeworkRecord[];
  materials: MaterialRecord[];
  notifications: NotificationRecord[];
  inviteCodes: InviteCodeRecord[];
  notificationSettings: NotificationSettings | null;
  serviceStatus: ServiceConfigurationStatus | null;
}
