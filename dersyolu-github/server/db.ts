import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type {
  AttendanceStatus,
  HomeworkRecord,
  HomeworkStatus,
  InviteCodeRecord,
  InviteCodeStatus,
  InviteTargetRole,
  LessonRecord,
  MaterialRecord,
  MaterialTargetType,
  MaterialType,
  NotificationRecord,
  NotificationSettings,
  PaymentRecord,
  PaymentStatus,
  PublicUser,
  StudentRecord,
  UserRole,
} from '../src/types/domain.ts';
import { generateInviteCode, hashPassword } from './auth.ts';
import { getUploadDirectory } from './services/storageService.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const db = new Database(path.join(DATA_DIR, 'repetitor.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIsoDate(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

export function diffDaysFromToday(targetIso: string): number {
  const today = todayIsoDate();
  const [ty, tm, td] = today.split('-').map(Number);
  const [y, m, d] = targetIso.split('-').map(Number);
  const utcToday = Date.UTC(ty, tm - 1, td);
  const utcTarget = Date.UTC(y, m - 1, d);
  return Math.round((utcTarget - utcToday) / (1000 * 60 * 60 * 24));
}

export function computeStudentPaymentStatus(nextPaymentDate: string, daysThreshold = 5): {
  status: PaymentStatus;
  daysUntilPayment: number;
} {
  const diff = diffDaysFromToday(nextPaymentDate);
  if (diff < 0) {
    return { status: 'overdue', daysUntilPayment: diff };
  }
  if (diff <= daysThreshold) {
    return { status: 'upcoming', daysUntilPayment: diff };
  }
  return { status: 'paid', daysUntilPayment: diff };
}

function createSamplePdfBuffer(title: string, lines: string[]): Buffer {
  const safeText = (s: string) =>
    s
      .replace(/[^\x20-\x7E]/g, (ch) => {
        const map: Record<string, string> = {
          ə: 'e',
          Ə: 'E',
          ü: 'u',
          Ü: 'U',
          ö: 'o',
          Ö: 'O',
          ğ: 'g',
          Ğ: 'G',
          ı: 'i',
          İ: 'I',
          ş: 's',
          Ş: 'S',
          ç: 'c',
          Ç: 'C',
        };
        return map[ch] || ' ';
      })
      .replace(/[()\\]/g, '');

  const contentLines = [
    'BT',
    '/F1 18 Tf',
    '50 750 Td',
    `(${safeText(title)}) Tj`,
    '/F1 12 Tf',
    '0 -32 Td',
    ...lines.flatMap((line) => [`(${safeText(line)}) Tj`, '0 -20 Td']),
    'ET',
  ].join('\n');

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(contentLines, 'utf8')} >> stream\n${contentLines}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj + '\n';
  }
  const xrefOffset = Buffer.byteLength(body, 'utf8');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(body, 'utf8');
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('teacher', 'parent', 'student')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      parent_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      grade TEXT NOT NULL,
      subject TEXT NOT NULL,
      group_name TEXT NOT NULL DEFAULT '',
      parent_name TEXT NOT NULL DEFAULT '',
      parent_email TEXT NOT NULL DEFAULT '',
      student_email TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL,
      schedule_summary TEXT NOT NULL,
      monthly_fee REAL NOT NULL,
      billing_cycle_days INTEGER NOT NULL DEFAULT 30,
      next_payment_date TEXT NOT NULL,
      teacher_notes TEXT NOT NULL DEFAULT '',
      progress_score INTEGER NOT NULL DEFAULT 75,
      invite_code TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      due_date TEXT NOT NULL,
      paid_date TEXT,
      status TEXT NOT NULL CHECK (status IN ('paid', 'upcoming', 'overdue')),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lessons (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lesson_date TEXT NOT NULL,
      lesson_time TEXT NOT NULL,
      subject TEXT NOT NULL,
      topic TEXT NOT NULL,
      attendance TEXT NOT NULL CHECK (attendance IN ('present', 'absent', 'late', 'planned')),
      notes TEXT NOT NULL DEFAULT '',
      progress_delta INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS homework (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lesson_id TEXT REFERENCES lessons(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'in_progress', 'completed')),
      teacher_feedback TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS materials (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      topic TEXT NOT NULL,
      material_type TEXT NOT NULL CHECK (material_type IN ('pdf', 'image', 'video', 'presentation', 'link', 'other')),
      file_url TEXT NOT NULL DEFAULT '',
      original_filename TEXT NOT NULL DEFAULT '',
      file_size INTEGER NOT NULL DEFAULT 0,
      target_type TEXT NOT NULL CHECK (target_type IN ('student', 'group', 'all')),
      student_id TEXT REFERENCES students(id) ON DELETE CASCADE,
      group_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_settings (
      id TEXT PRIMARY KEY,
      teacher_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      days_before INTEGER NOT NULL DEFAULT 3,
      send_hour TEXT NOT NULL DEFAULT '09:00',
      send_on_due_day INTEGER NOT NULL DEFAULT 1,
      send_when_overdue INTEGER NOT NULL DEFAULT 1,
      template_before TEXT NOT NULL,
      template_due_day TEXT NOT NULL,
      template_overdue TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      recipient_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      recipient_email TEXT NOT NULL DEFAULT '',
      student_id TEXT REFERENCES students(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      trigger_type TEXT NOT NULL CHECK (trigger_type IN ('before_due', 'due_day', 'overdue', 'manual', 'lesson', 'material')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email', 'both')),
      email_status TEXT NOT NULL CHECK (email_status IN ('sent', 'failed', 'skipped', 'not_configured')),
      email_error TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS student_invite_codes (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code TEXT UNIQUE NOT NULL,
      target_role TEXT NOT NULL CHECK (target_role IN ('student', 'parent', 'any')),
      expires_at TEXT NOT NULL,
      used_at TEXT,
      used_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      used_by_role TEXT CHECK (used_by_role IN ('student', 'parent')),
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_students_teacher ON students(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_students_user ON students(user_id);
    CREATE INDEX IF NOT EXISTS idx_students_parent ON students(parent_id);
    CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
    CREATE INDEX IF NOT EXISTS idx_lessons_student ON lessons(student_id);
    CREATE INDEX IF NOT EXISTS idx_homework_student ON homework(student_id);
    CREATE INDEX IF NOT EXISTS idx_materials_teacher ON materials(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_teacher ON notifications(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_invite_codes_student ON student_invite_codes(student_id);
  `);

  try {
    db.exec(`ALTER TABLE users ADD COLUMN google_id TEXT`);
  } catch {
    // Column may already exist
  }
  try {
    db.exec(`ALTER TABLE users ADD COLUMN avatar_url TEXT`);
  } catch {
    // Column may already exist
  }
  try {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id)`);
  } catch {
    // Index may already exist
  }

  const userCountRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (userCountRow.cnt === 0) {
    seedSampleData();
  }

  // Ensure every student row has a corresponding entry in student_invite_codes
  const studentsWithoutInviteRows = db
    .prepare(
      `SELECT s.* FROM students s
       WHERE NOT EXISTS (SELECT 1 FROM student_invite_codes sic WHERE sic.student_id = s.id)`
    )
    .all() as Array<{
    id: string;
    teacher_id: string;
    user_id: string | null;
    parent_id: string | null;
    invite_code: string;
    created_at: string;
  }>;

  const insertLegacyInvite = db.prepare(
    `INSERT INTO student_invite_codes
     (id, student_id, teacher_id, code, target_role, expires_at, used_at, used_by_user_id, used_by_role, revoked, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  );

  for (const s of studentsWithoutInviteRows) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7).toISOString();
    const alreadyUsed = Boolean(s.user_id && s.parent_id);
    const targetRole: InviteTargetRole =
      s.parent_id && !s.user_id ? 'student' : !s.parent_id && s.user_id ? 'parent' : 'any';

    insertLegacyInvite.run(
      crypto.randomUUID(),
      s.id,
      s.teacher_id,
      s.invite_code,
      targetRole,
      expiresAt,
      alreadyUsed ? s.created_at : null,
      alreadyUsed ? s.user_id : null,
      alreadyUsed ? 'student' : null,
      s.created_at
    );
  }
}

export function defaultNotificationTemplates(teacherId: string): NotificationSettings {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    teacherId,
    daysBefore: 3,
    sendHour: '09:00',
    sendOnDueDay: true,
    sendWhenOverdue: true,
    templateBefore:
      'Hörmətli {valideyn}, {sagird} üçün {tarix} tarixində {mebleg} AZN məbləğində aylıq tədris ödənişi yaxınlaşır.',
    templateDueDay:
      'Hörmətli {valideyn}, bu gün ({tarix}) {sagird} üçün {mebleg} AZN məbləğində aylıq ödəniş günüdür.',
    templateOverdue:
      'Hörmətli {valideyn}, {sagird} üçün {tarix} tarixli {mebleg} AZN ödənişin müddəti keçmişdir. Zəhmət olmasa ödənişi tamamlayın.',
    updatedAt: now,
  };
}

export function ensureTeacherNotificationSettings(teacherId: string): NotificationSettings {
  const existing = db
    .prepare('SELECT * FROM notification_settings WHERE teacher_id = ?')
    .get(teacherId) as
    | {
        id: string;
        teacher_id: string;
        days_before: number;
        send_hour: string;
        send_on_due_day: number;
        send_when_overdue: number;
        template_before: string;
        template_due_day: string;
        template_overdue: string;
        updated_at: string;
      }
    | undefined;

  if (existing) {
    return {
      id: existing.id,
      teacherId: existing.teacher_id,
      daysBefore: existing.days_before,
      sendHour: existing.send_hour,
      sendOnDueDay: existing.send_on_due_day === 1,
      sendWhenOverdue: existing.send_when_overdue === 1,
      templateBefore: existing.template_before,
      templateDueDay: existing.template_due_day,
      templateOverdue: existing.template_overdue,
      updatedAt: existing.updated_at,
    };
  }

  const defaults = defaultNotificationTemplates(teacherId);
  db.prepare(
    `INSERT INTO notification_settings
     (id, teacher_id, days_before, send_hour, send_on_due_day, send_when_overdue, template_before, template_due_day, template_overdue, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    defaults.id,
    defaults.teacherId,
    defaults.daysBefore,
    defaults.sendHour,
    defaults.sendOnDueDay ? 1 : 0,
    defaults.sendWhenOverdue ? 1 : 0,
    defaults.templateBefore,
    defaults.templateDueDay,
    defaults.templateOverdue,
    defaults.updatedAt
  );
  return defaults;
}

function seedSampleData(): void {
  const nowIso = new Date().toISOString();
  const today = todayIsoDate();

  const teacherId = crypto.randomUUID();
  const parent1Id = crypto.randomUUID();
  const parent2Id = crypto.randomUUID();
  const studentUser1Id = crypto.randomUUID();

  const insertUser = db.prepare(
    `INSERT INTO users (id, full_name, email, phone, password_hash, role, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  insertUser.run(
    teacherId,
    'Aysel Məmmədova',
    'aysel@dersyolu.az',
    '+994 50 512 34 56',
    hashPassword('Muellim123!'),
    'teacher',
    nowIso
  );
  insertUser.run(
    parent1Id,
    'Rəşad Əliyev',
    'resad@example.com',
    '+994 55 340 11 22',
    hashPassword('Valideyn123!'),
    'parent',
    nowIso
  );
  insertUser.run(
    parent2Id,
    'Günel Həsənova',
    'gunel@example.com',
    '+994 70 421 88 90',
    hashPassword('Valideyn123!'),
    'parent',
    nowIso
  );
  insertUser.run(
    studentUser1Id,
    'Murad Əliyev',
    'murad@example.com',
    '+994 51 890 45 12',
    hashPassword('Sagird123!'),
    'student',
    nowIso
  );

  ensureTeacherNotificationSettings(teacherId);

  const s1Id = crypto.randomUUID();
  const s2Id = crypto.randomUUID();
  const s3Id = crypto.randomUUID();
  const s4Id = crypto.randomUUID();

  const insertStudent = db.prepare(
    `INSERT INTO students
     (id, teacher_id, user_id, parent_id, full_name, grade, subject, group_name, parent_name, parent_email, student_email, start_date, schedule_summary, monthly_fee, billing_cycle_days, next_payment_date, teacher_notes, progress_score, invite_code, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertStudent.run(
    s1Id,
    teacherId,
    studentUser1Id,
    parent1Id,
    'Murad Əliyev',
    '11-ci sinif',
    'Riyaziyyat',
    'Abituriyent Qrupu A',
    'Rəşad Əliyev',
    'resad@example.com',
    'murad@example.com',
    addDaysIsoDate(today, -75),
    'Bazar ertəsi, Çərşənbə · 16:00',
    160,
    30,
    addDaysIsoDate(today, 2),
    'Triqonometriya və kvadrat tənliklərdə yüksək nəticə göstərir. Sınaq imtahanlarında sürət artırılmalıdır.',
    86,
    'DY-MURAD1',
    nowIso
  );

  insertStudent.run(
    s2Id,
    teacherId,
    null,
    parent2Id,
    'Ləman Həsənova',
    '9-cu sinif',
    'Fizika',
    'Fərdi',
    'Günel Həsənova',
    'gunel@example.com',
    'leman@example.com',
    addDaysIsoDate(today, -62),
    'Çərşənbə axşamı, Cümə · 17:30',
    140,
    30,
    addDaysIsoDate(today, -3),
    'Dinamika və Nyuton qanunları üzrə məsələ həllində diqqətlidir, ev tapşırıqlarını vaxtında təqdim edir.',
    78,
    'DY-LEMAN2',
    nowIso
  );

  insertStudent.run(
    s3Id,
    teacherId,
    null,
    null,
    'Kənan Quliyev',
    '10-cu sinif',
    'Riyaziyyat',
    'Abituriyent Qrupu A',
    'Elçin Quliyev',
    'elcin.quliyev@example.com',
    'kenan@example.com',
    addDaysIsoDate(today, -40),
    'Bazar ertəsi, Çərşənbə · 16:00',
    160,
    30,
    addDaysIsoDate(today, 22),
    'Loqarifmik funksiyalar mövzusunda möhkəm baza formalaşıb. Məntiq suallarında irəliləyiş var.',
    91,
    'DY-KENAN3',
    nowIso
  );

  insertStudent.run(
    s4Id,
    teacherId,
    null,
    null,
    'Nigar Rzayeva',
    '8-ci sinif',
    'İngilis dili',
    'Fərdi',
    'Səbinə Rzayeva',
    'sebine@example.com',
    'nigar@example.com',
    addDaysIsoDate(today, -30),
    'Cümə axşamı, Şənbə · 15:00',
    120,
    30,
    today,
    'Oxu və dinləmə bacarıqları sürətlə inkişaf edir. Zaman formaları üzrə əlavə məşqlər davam edir.',
    82,
    'DY-NIGAR4',
    nowIso
  );

  // Seed payment records
  const insertPayment = db.prepare(
    `INSERT INTO payments (id, student_id, teacher_id, amount, due_date, paid_date, status, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // Paid history
  insertPayment.run(
    crypto.randomUUID(),
    s1Id,
    teacherId,
    160,
    addDaysIsoDate(today, -28),
    addDaysIsoDate(today, -29),
    'paid',
    'Oktyabr ayı ödənişi (kart köçürməsi)',
    nowIso
  );
  insertPayment.run(
    crypto.randomUUID(),
    s1Id,
    teacherId,
    160,
    addDaysIsoDate(today, 2),
    null,
    'upcoming',
    'Növbəti aylıq ödəniş dövrü',
    nowIso
  );

  insertPayment.run(
    crypto.randomUUID(),
    s2Id,
    teacherId,
    140,
    addDaysIsoDate(today, -33),
    addDaysIsoDate(today, -33),
    'paid',
    'Ötən ayın fərdi dərs ödənişi',
    nowIso
  );
  insertPayment.run(
    crypto.randomUUID(),
    s2Id,
    teacherId,
    140,
    addDaysIsoDate(today, -3),
    null,
    'overdue',
    'Cari ay üzrə ödəniş gözlənilir',
    nowIso
  );

  insertPayment.run(
    crypto.randomUUID(),
    s3Id,
    teacherId,
    160,
    addDaysIsoDate(today, -8),
    addDaysIsoDate(today, -8),
    'paid',
    'Tam ödənilib',
    nowIso
  );

  insertPayment.run(
    crypto.randomUUID(),
    s4Id,
    teacherId,
    120,
    today,
    null,
    'upcoming',
    'Bu gün son ödəniş tarixidir',
    nowIso
  );

  // Seed lessons
  const insertLesson = db.prepare(
    `INSERT INTO lessons (id, student_id, teacher_id, lesson_date, lesson_time, subject, topic, attendance, notes, progress_delta, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const l1Id = crypto.randomUUID();
  const l2Id = crypto.randomUUID();
  const l3Id = crypto.randomUUID();

  insertLesson.run(
    l1Id,
    s1Id,
    teacherId,
    addDaysIsoDate(today, -7),
    '16:00',
    'Riyaziyyat',
    'Triqonometrik eyniliklər və çevirmə düsturları',
    'present',
    'Bütün sinif tapşırıqlarını sərbəst həll etdi.',
    4,
    nowIso
  );
  insertLesson.run(
    l2Id,
    s1Id,
    teacherId,
    addDaysIsoDate(today, -3),
    '16:00',
    'Riyaziyyat',
    'Tərs triqonometrik funksiyalar və tənliklər',
    'present',
    'Kiçik hesab səhvləri üzərində işlədik, mövzu tam mənimsənildi.',
    5,
    nowIso
  );
  insertLesson.run(
    crypto.randomUUID(),
    s1Id,
    teacherId,
    addDaysIsoDate(today, 1),
    '16:00',
    'Riyaziyyat',
    'Loqarifmik tənliklər və bərabərsizliklər',
    'planned',
    'Növbəti planlaşdırılmış dərs.',
    0,
    nowIso
  );

  insertLesson.run(
    l3Id,
    s2Id,
    teacherId,
    addDaysIsoDate(today, -4),
    '17:30',
    'Fizika',
    'Nyutonun ikinci qanunu və sürtünmə qüvvəsi',
    'present',
    'Qrafik məsələlərində əla analiz apardı.',
    4,
    nowIso
  );
  insertLesson.run(
    crypto.randomUUID(),
    s2Id,
    teacherId,
    addDaysIsoDate(today, 2),
    '17:30',
    'Fizika',
    'Impuls və enerjinin saxlanması qanunu',
    'planned',
    'Laboratoriya nümunələri ilə izah olunacaq.',
    0,
    nowIso
  );

  insertLesson.run(
    crypto.randomUUID(),
    s3Id,
    teacherId,
    addDaysIsoDate(today, -3),
    '16:00',
    'Riyaziyyat',
    'Tərs triqonometrik funksiyalar və tənliklər',
    'present',
    'Əlavə olimpiada tipli sual həll etdi.',
    6,
    nowIso
  );

  insertLesson.run(
    crypto.randomUUID(),
    s4Id,
    teacherId,
    addDaysIsoDate(today, 0),
    '15:00',
    'İngilis dili',
    'Present Perfect vs Past Simple kontekst məşqləri',
    'planned',
    'Bu günkü dərs cədvəlindədir.',
    0,
    nowIso
  );

  // Seed homework
  const insertHomework = db.prepare(
    `INSERT INTO homework (id, student_id, teacher_id, lesson_id, title, description, due_date, status, teacher_feedback, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertHomework.run(
    crypto.randomUUID(),
    s1Id,
    teacherId,
    l1Id,
    'Triqonometriya test toplusu №1–25',
    'DİM test toplusundan 1-dən 25-ə qədər tapşırıqları yazılı həll etmək.',
    addDaysIsoDate(today, -2),
    'completed',
    '25 tapşırıqdan 24-ü tam doğrudur.',
    nowIso
  );
  insertHomework.run(
    crypto.randomUUID(),
    s1Id,
    teacherId,
    l2Id,
    'Tərs triqonometrik tənliklər (15 misal)',
    'Dərsdə verilən iş vərəqinin B hissəsini tamamlamaq.',
    addDaysIsoDate(today, 1),
    'in_progress',
    '',
    nowIso
  );
  insertHomework.run(
    crypto.randomUUID(),
    s2Id,
    teacherId,
    l3Id,
    'Dinamika məsələləri — Sürtünmə əmsalı',
    'Fəsil 4 üzrə 10 ədəd qrafikli məsələnin həlli.',
    addDaysIsoDate(today, 2),
    'pending',
    '',
    nowIso
  );
  insertHomework.run(
    crypto.randomUUID(),
    s3Id,
    teacherId,
    null,
    'Loqarifmik ifadələrin sadələşdirilməsi',
    'İleri səviyyəli 12 tapşırıq.',
    addDaysIsoDate(today, 3),
    'completed',
    'Vaxtından əvvəl və səhvsiz təhvil verilib.',
    nowIso
  );

  // Create two real sample PDF files on disk for materials
  const uploadDir = getUploadDirectory();
  const mathPdfName = 'seed-riyaziyyat-triqonometriya.pdf';
  const physicsPdfName = 'seed-fizika-dinamika.pdf';

  fs.writeFileSync(
    path.join(uploadDir, mathPdfName),
    createSamplePdfBuffer('DersYolu — Triqonometriya Konspekti', [
      'Movzu: Esas triqonometrik eynilikler ve cevirme dusturlari',
      'sin^2(x) + cos^2(x) = 1',
      'tg(x) = sin(x) / cos(x), ctg(x) = cos(x) / sin(x)',
      'Muellim: Aysel Memmedova | Abituriyent Qrupu A',
    ])
  );
  fs.writeFileSync(
    path.join(uploadDir, physicsPdfName),
    createSamplePdfBuffer('DersYolu — Fizika Dinamika Qeydleri', [
      'Movzu: Nyuton qanunlari ve surtunme quvvesi',
      'F = m * a (Nyutonun II qanunu)',
      'F_surtunme = mu * N',
      'Muellim: Aysel Memmedova | Ferdi tedris materiali',
    ])
  );

  const insertMaterial = db.prepare(
    `INSERT INTO materials
     (id, teacher_id, title, description, subject, topic, material_type, file_url, original_filename, file_size, target_type, student_id, group_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertMaterial.run(
    crypto.randomUUID(),
    teacherId,
    'Triqonometrik eyniliklər — Dərs konspekti (PDF)',
    'Əsas düsturlar, çevirmə cədvəli və nümunə test izahları.',
    'Riyaziyyat',
    'Triqonometriya',
    'pdf',
    `/api/uploads/${mathPdfName}`,
    'Triqonometriya_Konspekt.pdf',
    fs.statSync(path.join(uploadDir, mathPdfName)).size,
    'group',
    null,
    'Abituriyent Qrupu A',
    nowIso
  );

  insertMaterial.run(
    crypto.randomUUID(),
    teacherId,
    'Dinamika və Nyuton qanunları — İş vərəqi',
    'Sürtünmə qüvvəsi və meylli müstəvi üzərində hərəkət məsələləri.',
    'Fizika',
    'Dinamika',
    'pdf',
    `/api/uploads/${physicsPdfName}`,
    'Fizika_Dinamika_IsVereqi.pdf',
    fs.statSync(path.join(uploadDir, physicsPdfName)).size,
    'student',
    s2Id,
    '',
    nowIso
  );

  insertMaterial.run(
    crypto.randomUUID(),
    teacherId,
    'Funksiyalar və qrafiklər — İnteraktiv video izah',
    'Kvadratik və loqarifmik funksiyaların qrafik analizini izah edən əlavə video dərs.',
    'Riyaziyyat',
    'Funksiyalar',
    'video',
    'https://www.khanacademy.org/math/algebra2',
    '',
    0,
    'student',
    s1Id,
    '',
    nowIso
  );

  insertMaterial.run(
    crypto.randomUUID(),
    teacherId,
    'İngilis dili zaman formaları cədvəli',
    'Bütün zamanların qısa müqayisəli təqdimatı və açar sözlər.',
    'İngilis dili',
    'Qrammatika',
    'presentation',
    'https://learnenglish.britishcouncil.org/grammar',
    '',
    0,
    'student',
    s4Id,
    '',
    nowIso
  );

  // Seed initial notifications
  const insertNotif = db.prepare(
    `INSERT INTO notifications
     (id, recipient_user_id, recipient_email, student_id, teacher_id, trigger_type, title, message, channel, email_status, email_error, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertNotif.run(
    crypto.randomUUID(),
    parent1Id,
    'resad@example.com',
    s1Id,
    teacherId,
    'before_due',
    'Ödəniş xatırlatması (2 gün qalıb)',
    `Hörmətli Rəşad Əliyev, Murad Əliyev üçün ${addDaysIsoDate(today, 2)} tarixində 160 AZN məbləğində aylıq tədris ödənişi yaxınlaşır.`,
    'both',
    'not_configured',
    'Test rejimində yalnız saytdaxili bildiriş yaradıldı.',
    0,
    nowIso
  );

  insertNotif.run(
    crypto.randomUUID(),
    parent2Id,
    'gunel@example.com',
    s2Id,
    teacherId,
    'overdue',
    'Gecikmiş ödəniş xatırlatması',
    `Hörmətli Günel Həsənova, Ləman Həsənova üçün ${addDaysIsoDate(today, -3)} tarixli 140 AZN ödənişin müddəti keçmişdir.`,
    'both',
    'not_configured',
    'Test rejimində yalnız saytdaxili bildiriş yaradıldı.',
    0,
    nowIso
  );

  insertNotif.run(
    crypto.randomUUID(),
    studentUser1Id,
    'murad@example.com',
    s1Id,
    teacherId,
    'material',
    'Yeni dərs materialı əlavə edildi',
    'Müəllim Aysel Məmmədova "Triqonometrik eyniliklər — Dərs konspekti (PDF)" materialını qrupunuzla paylaşdı.',
    'in_app',
    'skipped',
    '',
    0,
    nowIso
  );
}

// Helper mappers
export function mapUserRow(row: {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  created_at: string;
  google_id?: string | null;
  avatar_url?: string | null;
}): PublicUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    createdAt: row.created_at,
    googleId: row.google_id || null,
    avatarUrl: row.avatar_url || null,
  };
}

export function getPublicUserById(id: string): PublicUser | null {
  const row = db
    .prepare('SELECT id, full_name, email, phone, role, google_id, avatar_url, created_at FROM users WHERE id = ?')
    .get(id) as
    | {
        id: string;
        full_name: string;
        email: string;
        phone: string;
        role: UserRole;
        google_id?: string | null;
        avatar_url?: string | null;
        created_at: string;
      }
    | undefined;
  return row ? mapUserRow(row) : null;
}

export function getUserByGoogleId(googleId: string): PublicUser | null {
  const row = db
    .prepare(
      'SELECT id, full_name, email, phone, role, google_id, avatar_url, created_at FROM users WHERE google_id = ?'
    )
    .get(googleId) as
    | {
        id: string;
        full_name: string;
        email: string;
        phone: string;
        role: UserRole;
        google_id?: string | null;
        avatar_url?: string | null;
        created_at: string;
      }
    | undefined;
  return row ? mapUserRow(row) : null;
}

export function getUserByEmail(email: string): PublicUser | null {
  const row = db
    .prepare(
      'SELECT id, full_name, email, phone, role, google_id, avatar_url, created_at FROM users WHERE lower(email) = lower(?)'
    )
    .get(email) as
    | {
        id: string;
        full_name: string;
        email: string;
        phone: string;
        role: UserRole;
        google_id?: string | null;
        avatar_url?: string | null;
        created_at: string;
      }
    | undefined;
  return row ? mapUserRow(row) : null;
}

export function linkGoogleAccount(userId: string, googleId: string, avatarUrl?: string): void {
  db.prepare(
    `UPDATE users
     SET google_id = COALESCE(google_id, ?),
         avatar_url = COALESCE(avatar_url, ?)
     WHERE id = ?`
  ).run(googleId, avatarUrl || null, userId);
}

export function mapStudentRow(
  row: {
    id: string;
    teacher_id: string;
    user_id: string | null;
    parent_id: string | null;
    full_name: string;
    grade: string;
    subject: string;
    group_name: string;
    parent_name: string;
    parent_email: string;
    student_email: string;
    start_date: string;
    schedule_summary: string;
    monthly_fee: number;
    billing_cycle_days: number;
    next_payment_date: string;
    teacher_notes: string;
    progress_score: number;
    invite_code: string;
    created_at: string;
  },
  daysThreshold = 5
): StudentRecord {
  const computed = computeStudentPaymentStatus(row.next_payment_date, daysThreshold);
  return {
    id: row.id,
    teacherId: row.teacher_id,
    userId: row.user_id,
    parentId: row.parent_id,
    fullName: row.full_name,
    grade: row.grade,
    subject: row.subject,
    groupName: row.group_name,
    parentName: row.parent_name,
    parentEmail: row.parent_email,
    studentEmail: row.student_email,
    startDate: row.start_date,
    scheduleSummary: row.schedule_summary,
    monthlyFee: row.monthly_fee,
    billingCycleDays: row.billing_cycle_days,
    nextPaymentDate: row.next_payment_date,
    paymentStatus: computed.status,
    daysUntilPayment: computed.daysUntilPayment,
    teacherNotes: row.teacher_notes,
    progressScore: row.progress_score,
    inviteCode: row.invite_code,
    createdAt: row.created_at,
  };
}

export function createUniqueInviteCode(): string {
  for (let i = 0; i < 12; i += 1) {
    const candidate = generateInviteCode();
    const existingStudent = db.prepare('SELECT id FROM students WHERE invite_code = ?').get(candidate);
    const existingCode = db
      .prepare('SELECT id FROM student_invite_codes WHERE upper(code) = ?')
      .get(candidate.toUpperCase());
    if (!existingStudent && !existingCode) {
      return candidate;
    }
  }
  return `DY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function computeInviteCodeStatus(row: {
  used_at: string | null;
  revoked: number;
  expires_at: string;
}): InviteCodeStatus {
  if (row.revoked === 1) return 'revoked';
  if (row.used_at) return 'used';
  if (Date.now() > new Date(row.expires_at).getTime()) return 'expired';
  return 'active';
}

export function mapInviteCodeRow(row: {
  id: string;
  student_id: string;
  student_name?: string;
  teacher_id: string;
  code: string;
  target_role: InviteTargetRole;
  expires_at: string;
  used_at: string | null;
  used_by_user_id: string | null;
  used_by_name?: string;
  used_by_role: 'student' | 'parent' | null;
  revoked: number;
  created_at: string;
}): InviteCodeRecord {
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name,
    teacherId: row.teacher_id,
    code: row.code,
    targetRole: row.target_role,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    usedByUserId: row.used_by_user_id,
    usedByName: row.used_by_name,
    usedByRole: row.used_by_role,
    revoked: row.revoked === 1,
    status: computeInviteCodeStatus(row),
    createdAt: row.created_at,
  };
}

export function createStudentInviteCodeRecord(params: {
  studentId: string;
  teacherId: string;
  targetRole: InviteTargetRole;
  ttlHours: number;
}): InviteCodeRecord {
  const safeHours = Math.min(24 * 30, Math.max(1, Math.round(params.ttlHours || 72)));
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + safeHours * 60 * 60 * 1000).toISOString();
  const code = createUniqueInviteCode();
  const id = crypto.randomUUID();

  // Revoke any previous unused codes for the same student & target role so codes stay clean
  db.prepare(
    `UPDATE student_invite_codes SET revoked = 1
     WHERE student_id = ? AND teacher_id = ? AND target_role = ? AND used_at IS NULL AND revoked = 0`
  ).run(params.studentId, params.teacherId, params.targetRole);

  db.prepare(
    `INSERT INTO student_invite_codes
     (id, student_id, teacher_id, code, target_role, expires_at, used_at, used_by_user_id, used_by_role, revoked, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 0, ?)`
  ).run(id, params.studentId, params.teacherId, code, params.targetRole, expiresAt, createdAt);

  db.prepare('UPDATE students SET invite_code = ? WHERE id = ? AND teacher_id = ?').run(
    code,
    params.studentId,
    params.teacherId
  );

  const row = db
    .prepare(
      `SELECT sic.*, s.full_name as student_name
       FROM student_invite_codes sic
       JOIN students s ON s.id = sic.student_id
       WHERE sic.id = ?`
    )
    .get(id) as Parameters<typeof mapInviteCodeRow>[0];

  return mapInviteCodeRow(row);
}

export function validateInviteCodeForRole(
  rawCode: string,
  userRole: 'student' | 'parent',
  existingUserId?: string
): {
  inviteRow: {
    id: string;
    student_id: string;
    teacher_id: string;
    code: string;
    target_role: InviteTargetRole;
    expires_at: string;
    used_at: string | null;
    revoked: number;
  };
  studentRow: Parameters<typeof mapStudentRow>[0];
} {
  const normalized = rawCode.trim().toUpperCase();
  const inviteRow = db
    .prepare('SELECT * FROM student_invite_codes WHERE upper(code) = ?')
    .get(normalized) as
    | {
        id: string;
        student_id: string;
        teacher_id: string;
        code: string;
        target_role: InviteTargetRole;
        expires_at: string;
        used_at: string | null;
        revoked: number;
      }
    | undefined;

  if (!inviteRow) {
    throw new Error('Bu dəvət kodu tapılmadı. Kodu düzgün yazdığınızdan əmin olun.');
  }
  if (inviteRow.revoked === 1) {
    throw new Error('Bu dəvət kodu müəllim tərəfindən ləğv edilib. Yeni kod istəyin.');
  }
  if (inviteRow.used_at) {
    throw new Error('Bu dəvət kodu artıq 1 dəfə istifadə olunub. Müəllimdən yeni kod istəyin.');
  }
  if (Date.now() > new Date(inviteRow.expires_at).getTime()) {
    throw new Error('Bu dəvət kodunun etibarlılıq müddəti bitib. Müəllimdən yeni kod istəyin.');
  }
  if (inviteRow.target_role !== 'any' && inviteRow.target_role !== userRole) {
    throw new Error(
      inviteRow.target_role === 'student'
        ? 'Bu dəvət kodu yalnız şagird qeydiyyatı üçündür.'
        : 'Bu dəvət kodu yalnız valideyn qeydiyyatı üçündür.'
    );
  }

  const studentRow = db
    .prepare('SELECT * FROM students WHERE id = ?')
    .get(inviteRow.student_id) as Parameters<typeof mapStudentRow>[0] | undefined;

  if (!studentRow) {
    throw new Error('Dəvət koduna uyğun şagird profili tapılmadı.');
  }

  if (userRole === 'student' && studentRow.user_id && studentRow.user_id !== existingUserId) {
    throw new Error('Bu şagird profili artıq başqa şagird hesabı ilə əlaqələndirilib.');
  }
  if (userRole === 'parent' && studentRow.parent_id && studentRow.parent_id !== existingUserId) {
    throw new Error('Bu şagird profili artıq başqa valideyn hesabı ilə əlaqələndirilib.');
  }

  return { inviteRow, studentRow };
}

export function markInviteCodeUsedAndLink(params: {
  inviteId: string;
  studentId: string;
  userId: string;
  userRole: 'student' | 'parent';
  fullName: string;
  email: string;
}): void {
  const nowIso = new Date().toISOString();
  const updateRes = db
    .prepare(
      `UPDATE student_invite_codes
       SET used_at = ?, used_by_user_id = ?, used_by_role = ?
       WHERE id = ? AND used_at IS NULL AND revoked = 0`
    )
    .run(nowIso, params.userId, params.userRole, params.inviteId);

  if (updateRes.changes !== 1) {
    throw new Error('Bu dəvət kodu artıq istifadə olunub.');
  }

  if (params.userRole === 'student') {
    db.prepare(
      `UPDATE students SET user_id = ?, student_email = COALESCE(NULLIF(student_email, ''), ?)
       WHERE id = ?`
    ).run(params.userId, params.email, params.studentId);
  } else {
    db.prepare(
      `UPDATE students SET parent_id = ?, parent_name = COALESCE(NULLIF(parent_name, ''), ?), parent_email = COALESCE(NULLIF(parent_email, ''), ?)
       WHERE id = ?`
    ).run(params.userId, params.fullName, params.email, params.studentId);
  }
}

export type {
  AttendanceStatus,
  HomeworkRecord,
  HomeworkStatus,
  InviteCodeRecord,
  InviteCodeStatus,
  InviteTargetRole,
  LessonRecord,
  MaterialRecord,
  MaterialTargetType,
  MaterialType,
  NotificationRecord,
  PaymentRecord,
};
