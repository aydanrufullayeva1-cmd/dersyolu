import type {
  AttendanceStatus,
  AuthSession,
  DashboardPayload,
  HomeworkStatus,
  InviteCodeRecord,
  InviteTargetRole,
  MaterialTargetType,
  MaterialType,
  NotificationSettings,
  PublicUser,
  StudentRecord,
  UserRole,
} from '../types/domain.ts';

// Session token is kept strictly in JS memory (never localStorage or sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');

function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const clean = path.replace(/^\/+/, '');
  return `${BASE_PREFIX}${clean}`;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(resolveApiUrl(path), {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      (res.status === 404
        ? 'API xidməti tapılmadı (404). Zəhmət olmasa səhifəni yeniləyin və ya serverin işlək olduğundan əmin olun.'
        : `Sorğu yerinə yetirilmədi (Kod: ${res.status}).`);
    throw new Error(message);
  }

  return data as T;
}

export const api = {
  async getAuthConfig(): Promise<{ googleClientId: string }> {
    return apiRequest<{ googleClientId: string }>('/api/auth/config');
  },

  async googleAuth(payload: {
    credential?: string;
    role?: UserRole;
    inviteCode?: string;
    phone?: string;
    isMock?: boolean;
    email?: string;
    name?: string;
  }): Promise<
    | AuthSession
    | {
        needsRegistration: true;
        googleUser: {
          googleId: string;
          email: string;
          fullName: string;
          avatarUrl: string | null;
        };
      }
  > {
    const res = await apiRequest<
      | AuthSession
      | {
          needsRegistration: true;
          googleUser: {
            googleId: string;
            email: string;
            fullName: string;
            avatarUrl: string | null;
          };
        }
    >('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if ('token' in res && res.token) {
      setAuthToken(res.token);
    }
    return res;
  },

  async login(email: string, password: string): Promise<AuthSession> {
    const res = await apiRequest<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(res.token);
    return res;
  },

  async register(payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    role: UserRole;
    inviteCode?: string;
  }): Promise<AuthSession> {
    const res = await apiRequest<AuthSession>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.token);
    return res;
  },

  async forgotPassword(email: string): Promise<{
    ok: boolean;
    emailSent: boolean;
    message: string;
    previewCode?: string;
  }> {
    return apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  async resetPassword(payload: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<{ ok: boolean; message: string }> {
    return apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getMe(): Promise<{ user: PublicUser }> {
    return apiRequest('/api/auth/me');
  },

  async getDashboard(): Promise<DashboardPayload> {
    return apiRequest('/api/dashboard');
  },

  async createStudent(payload: {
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
    teacherNotes: string;
    progressScore: number;
  }): Promise<{ student: StudentRecord }> {
    return apiRequest('/api/students', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateStudent(
    id: string,
    payload: Partial<{
      fullName: string;
      grade: string;
      subject: string;
      groupName: string;
      parentName: string;
      parentEmail: string;
      studentEmail: string;
      scheduleSummary: string;
      monthlyFee: number;
      billingCycleDays: number;
      nextPaymentDate: string;
      teacherNotes: string;
      progressScore: number;
    }>
  ): Promise<{ student: StudentRecord }> {
    return apiRequest(`/api/students/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async deleteStudent(id: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/students/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async linkStudentByCode(inviteCode: string): Promise<{ student: StudentRecord }> {
    return apiRequest('/api/students/link', {
      method: 'POST',
      body: JSON.stringify({ inviteCode }),
    });
  },

  async regenerateInviteCode(
    studentId: string,
    payload?: { targetRole?: InviteTargetRole; ttlHours?: number }
  ): Promise<{ student: StudentRecord; invite: InviteCodeRecord }> {
    return apiRequest(`/api/students/${encodeURIComponent(studentId)}/regenerate-invite`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  },

  async createInviteCode(payload: {
    studentId: string;
    targetRole: InviteTargetRole;
    ttlHours: number;
    sendEmail: boolean;
  }): Promise<{ invite: InviteCodeRecord; emailStatus: string; emailError: string }> {
    return apiRequest('/api/invite-codes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async revokeInviteCode(inviteId: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/invite-codes/${encodeURIComponent(inviteId)}/revoke`, {
      method: 'PATCH',
    });
  },

  async markPaymentPaid(
    studentId: string,
    payload?: { paidDate?: string; amount?: number; note?: string }
  ): Promise<{ ok: boolean; nextPaymentDate: string }> {
    return apiRequest(`/api/payments/${encodeURIComponent(studentId)}/mark-paid`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  },

  async updateNotificationSettings(
    payload: Omit<NotificationSettings, 'id' | 'teacherId' | 'updatedAt'>
  ): Promise<{ settings: NotificationSettings }> {
    return apiRequest('/api/notification-settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async runReminders(): Promise<{
    ok: boolean;
    createdCount: number;
    emailSentCount: number;
    emailFailedCount: number;
    notConfiguredCount: number;
    errors: string[];
  }> {
    return apiRequest('/api/notifications/run-reminders', {
      method: 'POST',
    });
  },

  async sendManualReminder(payload: {
    studentId: string;
    title: string;
    message: string;
    sendEmail: boolean;
  }): Promise<{ ok: boolean; emailStatus: string; emailError: string }> {
    return apiRequest('/api/notifications/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async markNotificationRead(id: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
  },

  async createLesson(payload: {
    studentId: string;
    lessonDate: string;
    lessonTime: string;
    subject: string;
    topic: string;
    attendance: AttendanceStatus;
    notes: string;
    progressDelta: number;
  }): Promise<{ ok: boolean; id: string }> {
    return apiRequest('/api/lessons', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateLesson(
    id: string,
    payload: { attendance?: AttendanceStatus; notes?: string; topic?: string }
  ): Promise<{ ok: boolean }> {
    return apiRequest(`/api/lessons/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async createHomework(payload: {
    studentId: string;
    title: string;
    description: string;
    dueDate: string;
  }): Promise<{ ok: boolean; id: string }> {
    return apiRequest('/api/homework', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateHomework(
    id: string,
    payload: { status: HomeworkStatus; teacherFeedback?: string }
  ): Promise<{ ok: boolean }> {
    return apiRequest(`/api/homework/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async uploadFile(file: File): Promise<{
    fileUrl: string;
    originalFilename: string;
    fileSize: number;
  }> {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest('/api/upload', {
      method: 'POST',
      body: formData,
    });
  },

  async createMaterial(payload: {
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
    groupName: string;
  }): Promise<{ ok: boolean; id: string }> {
    return apiRequest('/api/materials', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async deleteMaterial(id: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/materials/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};

export function buildAuthenticatedFileUrl(fileUrl: string): string {
  if (!fileUrl) return '#';
  if (fileUrl.startsWith('/api/uploads/') && inMemoryToken) {
    const sep = fileUrl.includes('?') ? '&' : '?';
    return `${fileUrl}${sep}token=${encodeURIComponent(inMemoryToken)}`;
  }
  return fileUrl;
}
