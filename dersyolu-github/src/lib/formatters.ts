import type {
  AttendanceStatus,
  EmailDeliveryStatus,
  HomeworkStatus,
  InviteCodeStatus,
  InviteTargetRole,
  MaterialType,
  PaymentStatus,
  UserRole,
} from '../types/domain.ts';

const AZ_MONTHS = [
  'yanvar',
  'fevral',
  'mart',
  'aprel',
  'may',
  'iyun',
  'iyul',
  'avqust',
  'sentyabr',
  'oktyabr',
  'noyabr',
  'dekabr',
];

export function formatAzDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const datePart = isoDate.slice(0, 10);
  const parts = datePart.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return isoDate;
  }
  const [y, m, d] = parts;
  const monthName = AZ_MONTHS[m - 1] || '';
  return `${d} ${monthName} ${y}`;
}

export function formatShortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const datePart = isoDate.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatCurrencyAzn(amount: number): string {
  return `${Number(amount).toFixed(0)} ₼`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'teacher':
      return 'Müəllim';
    case 'parent':
      return 'Valideyn';
    case 'student':
      return 'Şagird';
  }
}

export function getPaymentStatusLabel(status: PaymentStatus): string {
  switch (status) {
    case 'paid':
      return 'Ödənilib';
    case 'upcoming':
      return 'Yaxınlaşır';
    case 'overdue':
      return 'Gecikib';
  }
}

export function getAttendanceLabel(status: AttendanceStatus): string {
  switch (status) {
    case 'present':
      return 'İştirak edib';
    case 'absent':
      return 'Qayıb';
    case 'late':
      return 'Gecikib';
    case 'planned':
      return 'Planlaşdırılıb';
  }
}

export function getHomeworkStatusLabel(status: HomeworkStatus): string {
  switch (status) {
    case 'pending':
      return 'Gözləyir';
    case 'in_progress':
      return 'İcra olunur';
    case 'completed':
      return 'Tamamlanıb';
  }
}

export function getMaterialTypeLabel(type: MaterialType): string {
  switch (type) {
    case 'pdf':
      return 'PDF sənəd';
    case 'image':
      return 'Şəkil';
    case 'video':
      return 'Video dərs';
    case 'presentation':
      return 'Təqdimat';
    case 'link':
      return 'Veb keçid';
    case 'other':
      return 'Digər fayl';
  }
}

export function getEmailDeliveryLabel(status: EmailDeliveryStatus): string {
  switch (status) {
    case 'sent':
      return 'E-poçt göndərildi';
    case 'failed':
      return 'E-poçt xətası';
    case 'not_configured':
      return 'E-poçt qoşulmayıb';
    case 'skipped':
      return 'Saytdaxili bildiriş';
  }
}

export function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
}

export function getInviteTargetLabel(target: InviteTargetRole): string {
  switch (target) {
    case 'student':
      return 'Şagird üçün';
    case 'parent':
      return 'Valideyn üçün';
    case 'any':
      return 'Valideyn və ya Şagird';
  }
}

export function getInviteStatusLabel(status: InviteCodeStatus): string {
  switch (status) {
    case 'active':
      return 'Aktivdir';
    case 'used':
      return 'İstifadə olunub';
    case 'expired':
      return 'Müddəti bitib';
    case 'revoked':
      return 'Ləğv edilib';
  }
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
