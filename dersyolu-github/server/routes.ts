import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import {
  type AuthenticatedRequest,
  createAuthMiddleware,
  createRateLimiter,
  hashPassword,
  hashResetCode,
  isValidSafeExternalUrl,
  requireRole,
  signSessionToken,
  verifyPassword,
} from './auth.ts';
import {
  addDaysIsoDate,
  createStudentInviteCodeRecord,
  createUniqueInviteCode,
  db,
  diffDaysFromToday,
  ensureTeacherNotificationSettings,
  getPublicUserById,
  getUserByEmail,
  getUserByGoogleId,
  linkGoogleAccount,
  mapInviteCodeRow,
  mapStudentRow,
  mapUserRow,
  markInviteCodeUsedAndLink,
  todayIsoDate,
  validateInviteCodeForRole,
} from './db.ts';
import { getEmailServiceStatus, sendEmail } from './services/emailService.ts';
import { runPaymentRemindersForTeacher } from './services/reminderService.ts';
import {
  createUploadMiddleware,
  forwardFileToWebhookIfEnabled,
  getMaxUploadMb,
  getStorageServiceStatus,
  resolveSafeStoredFile,
} from './services/storageService.ts';
import type {
  AttendanceStatus,
  HomeworkStatus,
  InviteCodeRecord,
  InviteTargetRole,
  MaterialTargetType,
  MaterialType,
  NotificationTriggerType,
  PaymentStatus,
  UserRole,
} from '../src/types/domain.ts';

const requireAuth = createAuthMiddleware(getPublicUserById);
const requireUploadAuth = createAuthMiddleware(getPublicUserById, { allowQueryToken: true });
const uploadMiddleware = createUploadMiddleware();
const authRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 60 });

function isValidRole(role: unknown): role is UserRole {
  return role === 'teacher' || role === 'parent' || role === 'student';
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function isValidIsoDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function sanitizeText(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function getScopedRawStudents(user: { id: string; role: UserRole }) {
  if (user.role === 'teacher') {
    return db
      .prepare('SELECT * FROM students WHERE teacher_id = ? ORDER BY created_at DESC')
      .all(user.id) as Array<Parameters<typeof mapStudentRow>[0]>;
  }
  if (user.role === 'parent') {
    return db
      .prepare('SELECT * FROM students WHERE parent_id = ? ORDER BY created_at DESC')
      .all(user.id) as Array<Parameters<typeof mapStudentRow>[0]>;
  }
  return db
    .prepare('SELECT * FROM students WHERE user_id = ? ORDER BY created_at DESC')
    .all(user.id) as Array<Parameters<typeof mapStudentRow>[0]>;
}

export function createApiRouter() {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'DərsYolu API',
      database: 'sqlite',
      timestamp: new Date().toISOString(),
    });
  });

  // --- AUTH ENDPOINTS ---

  const getGoogleClientId = (): string =>
    process.env.GOOGLE_CLIENT_ID?.trim() || process.env.VITE_GOOGLE_CLIENT_ID?.trim() || '';

  const getGoogleClient = () => {
    const id = getGoogleClientId();
    return new OAuth2Client(id);
  };

  async function verifyGoogleCredential(credential: string) {
    const clientId = getGoogleClientId();
    if (clientId) {
      try {
        const client = getGoogleClient();
        const ticket = await client.verifyIdToken({
          idToken: credential,
          audience: clientId,
        });
        const payload = ticket.getPayload();
        if (!payload || !payload.email) {
          throw new Error('Google profilində e-poçt ünvanı tapılmadı.');
        }
        return {
          googleId: payload.sub,
          email: payload.email.toLowerCase(),
          fullName: payload.name || payload.email.split('@')[0],
          avatarUrl: payload.picture || null,
          emailVerified: payload.email_verified ?? true,
        };
      } catch (clientErr) {
        // Fallback to tokeninfo endpoint if client library verification encountered issues
        console.warn('Google client library verification fallback to tokeninfo:', clientErr);
      }
    }

    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
    if (!res.ok) {
      throw new Error('Google təsdiq tokeni etibarsızdır və ya müddəti bitib.');
    }
    const data = (await res.json()) as {
      sub?: string;
      email?: string;
      name?: string;
      picture?: string;
      email_verified?: string | boolean;
      error_description?: string;
    };
    if (!data.email || !data.sub) {
      throw new Error(data.error_description || 'Google hesabı təsdiqlənmədi.');
    }
    return {
      googleId: data.sub,
      email: data.email.toLowerCase(),
      fullName: data.name || data.email.split('@')[0],
      avatarUrl: data.picture || null,
      emailVerified: data.email_verified === 'true' || data.email_verified === true,
    };
  }

  router.get('/auth/config', (_req: Request, res: Response) => {
    res.json({
      googleClientId: getGoogleClientId(),
    });
  });

  router.post('/auth/google', authRateLimiter, async (req: Request, res: Response) => {
    const credential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
    const isMock = Boolean(req.body?.isMock);
    const role = req.body?.role;
    const inviteCode = sanitizeText(req.body?.inviteCode, 32).toUpperCase();
    const phone = sanitizeText(req.body?.phone, 40);

    let googleUser: {
      googleId: string;
      email: string;
      fullName: string;
      avatarUrl: string | null;
    };

    try {
      if (isMock) {
        const mockEmail = sanitizeText(req.body?.email, 160).toLowerCase() || 'google.user@example.com';
        const mockName = sanitizeText(req.body?.name, 120) || 'Google İstifadəçisi';
        googleUser = {
          googleId: `mock-google-${crypto.createHash('md5').update(mockEmail).digest('hex').slice(0, 14)}`,
          email: mockEmail,
          fullName: mockName,
          avatarUrl: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(mockName)}`,
        };
      } else {
        if (!credential) {
          res.status(400).json({ error: 'Google giriş tokeni (credential) təqdim olunmayıb.' });
          return;
        }
        googleUser = await verifyGoogleCredential(credential);
      }
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Google ilə daxil olma zamanı xəta baş verdi.',
      });
      return;
    }

    // 1. Check if user already exists in DB by google_id or email
    let existingUser = getUserByGoogleId(googleUser.googleId);
    if (!existingUser) {
      existingUser = getUserByEmail(googleUser.email);
      if (existingUser) {
        linkGoogleAccount(existingUser.id, googleUser.googleId, googleUser.avatarUrl || undefined);
        existingUser = getPublicUserById(existingUser.id);
      }
    }

    // 2. If user exists -> sign token and log in immediately
    if (existingUser) {
      const token = signSessionToken(existingUser);
      res.json({ token, user: existingUser });
      return;
    }

    // 3. User does not exist yet -> New registration
    // If role is missing or invalid, signal frontend that user role needs to be selected
    if (!role || !isValidRole(role)) {
      res.json({
        needsRegistration: true,
        googleUser: {
          googleId: googleUser.googleId,
          email: googleUser.email,
          fullName: googleUser.fullName,
          avatarUrl: googleUser.avatarUrl,
        },
      });
      return;
    }

    // Validate invite code if provided
    let validatedInvite: ReturnType<typeof validateInviteCodeForRole> | null = null;
    if (inviteCode && (role === 'parent' || role === 'student')) {
      try {
        validatedInvite = validateInviteCodeForRole(inviteCode, role);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Dəvət kodu etibarsızdır.',
        });
        return;
      }
    }

    const userId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const randomPasswordHash = hashPassword(crypto.randomBytes(32).toString('hex'));

    try {
      const registerTx = db.transaction(() => {
        db.prepare(
          `INSERT INTO users (id, full_name, email, phone, password_hash, role, google_id, avatar_url, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          userId,
          googleUser.fullName,
          googleUser.email,
          phone,
          randomPasswordHash,
          role,
          googleUser.googleId,
          googleUser.avatarUrl || null,
          createdAt
        );

        if (role === 'teacher') {
          ensureTeacherNotificationSettings(userId);
        } else if (validatedInvite) {
          markInviteCodeUsedAndLink({
            inviteId: validatedInvite.inviteRow.id,
            studentId: validatedInvite.studentRow.id,
            userId,
            userRole: role,
            fullName: googleUser.fullName,
            email: googleUser.email,
          });
        } else if (role === 'parent') {
          db.prepare(
            `UPDATE students SET parent_id = ?, parent_name = COALESCE(NULLIF(parent_name, ''), ?)
             WHERE lower(parent_email) = ? AND parent_id IS NULL`
          ).run(userId, googleUser.fullName, googleUser.email);
        } else if (role === 'student') {
          db.prepare(
            `UPDATE students SET user_id = ? WHERE lower(student_email) = ? AND user_id IS NULL`
          ).run(userId, googleUser.email);
        }
      });

      registerTx();
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Google ilə qeydiyyat zamanı xəta baş verdi.',
      });
      return;
    }

    const newUser = getPublicUserById(userId)!;
    const token = signSessionToken(newUser);
    res.status(201).json({ token, user: newUser });
  });

  router.post('/auth/register', authRateLimiter, (req: Request, res: Response) => {
    const fullName = sanitizeText(req.body?.fullName, 120);
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const phone = sanitizeText(req.body?.phone, 40);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = req.body?.role;
    const inviteCode = sanitizeText(req.body?.inviteCode, 32).toUpperCase();

    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Ad və soyad ən azı 2 simvol olmalıdır.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Düzgün e-poçt ünvanı daxil edin.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Şifrə ən azı 6 simvoldan ibarət olmalıdır.' });
      return;
    }
    if (!isValidRole(role)) {
      res.status(400).json({ error: 'İstifadəçi rolu düzgün seçilməyib (müəllim, valideyn və ya şagird).' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'Bu e-poçt ünvanı ilə artıq hesab mövcuddur.' });
      return;
    }

    let validatedInvite: ReturnType<typeof validateInviteCodeForRole> | null = null;
    if (inviteCode && (role === 'parent' || role === 'student')) {
      try {
        validatedInvite = validateInviteCodeForRole(inviteCode, role);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Dəvət kodu etibarsızdır.',
        });
        return;
      }
    }

    const userId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const passwordHash = hashPassword(password);

    try {
      const registerTx = db.transaction(() => {
        db.prepare(
          `INSERT INTO users (id, full_name, email, phone, password_hash, role, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(userId, fullName, email, phone, passwordHash, role, createdAt);

        if (role === 'teacher') {
          ensureTeacherNotificationSettings(userId);
        } else if (validatedInvite) {
          markInviteCodeUsedAndLink({
            inviteId: validatedInvite.inviteRow.id,
            studentId: validatedInvite.studentRow.id,
            userId,
            userRole: role,
            fullName,
            email,
          });
        } else if (role === 'parent') {
          db.prepare(
            `UPDATE students SET parent_id = ?, parent_name = COALESCE(NULLIF(parent_name, ''), ?)
             WHERE lower(parent_email) = ? AND parent_id IS NULL`
          ).run(userId, fullName, email);
        } else if (role === 'student') {
          db.prepare(
            `UPDATE students SET user_id = ? WHERE lower(student_email) = ? AND user_id IS NULL`
          ).run(userId, email);
        }
      });

      registerTx();
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Qeydiyyat zamanı xəta baş verdi.',
      });
      return;
    }

    const user = getPublicUserById(userId)!;
    const token = signSessionToken(user);
    res.status(201).json({ token, user });
  });

  router.post('/auth/login', authRateLimiter, (req: Request, res: Response) => {
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'E-poçt və şifrə daxil edilməlidir.' });
      return;
    }

    const row = db
      .prepare('SELECT id, full_name, email, phone, password_hash, role, created_at FROM users WHERE lower(email) = ?')
      .get(email) as
      | {
          id: string;
          full_name: string;
          email: string;
          phone: string;
          password_hash: string;
          role: UserRole;
          created_at: string;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'E-poçt ünvanı və ya şifrə yanlışdır.' });
      return;
    }

    // Ensure any unlinked matching student rows link cleanly on sign-in
    if (row.role === 'parent') {
      db.prepare(
        `UPDATE students SET parent_id = ? WHERE lower(parent_email) = ? AND parent_id IS NULL`
      ).run(row.id, email);
    } else if (row.role === 'student') {
      db.prepare(
        `UPDATE students SET user_id = ? WHERE lower(student_email) = ? AND user_id IS NULL`
      ).run(row.id, email);
    }

    const user = mapUserRow(row);
    const token = signSessionToken(user);
    res.json({ token, user });
  });

  router.post('/auth/forgot-password', authRateLimiter, async (req: Request, res: Response) => {
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Düzgün e-poçt ünvanı daxil edin.' });
      return;
    }

    const user = db
      .prepare('SELECT id, full_name, email FROM users WHERE lower(email) = ?')
      .get(email) as { id: string; full_name: string; email: string } | undefined;

    if (!user) {
      res.status(404).json({ error: 'Bu e-poçt ünvanı ilə qeydiyyatdan keçmiş istifadəçi tapılmadı.' });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 1000 * 60 * 30).toISOString();
    const nowIso = new Date().toISOString();

    db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE user_id = ? AND used = 0').run(user.id);
    db.prepare(
      `INSERT INTO password_reset_tokens (id, user_id, code_hash, expires_at, used, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`
    ).run(crypto.randomUUID(), user.id, hashResetCode(code), expiresAt, nowIso);

    const emailResult = await sendEmail({
      to: user.email,
      subject: 'DərsYolu — Şifrə bərpa kodu',
      text: `Salam ${user.full_name},\n\nŞifrənizi yeniləmək üçün təsdiq kodunuz: ${code}\nBu kod 30 dəqiqə ərzində etibarlıdır.`,
    });

    const emailStatus = getEmailServiceStatus();
    res.json({
      ok: true,
      emailSent: emailResult.ok,
      emailStatus: emailResult.status,
      message: emailResult.ok
        ? 'Bərpa kodu e-poçt ünvanınıza göndərildi.'
        : 'Xarici e-poçt xidməti qoşulmadığı üçün bərpa kodu aşağıda göstərilir.',
      previewCode: emailStatus.provider === 'console' || !emailResult.ok ? code : undefined,
    });
  });

  router.post('/auth/reset-password', authRateLimiter, (req: Request, res: Response) => {
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const code = sanitizeText(req.body?.code, 12);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!isValidEmail(email) || !code || newPassword.length < 6) {
      res.status(400).json({ error: 'E-poçt, təsdiq kodu və ən azı 6 simvollu yeni şifrə tələb olunur.' });
      return;
    }

    const user = db
      .prepare('SELECT id FROM users WHERE lower(email) = ?')
      .get(email) as { id: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'İstifadəçi tapılmadı.' });
      return;
    }

    const tokenRow = db
      .prepare(
        `SELECT id, code_hash, expires_at FROM password_reset_tokens
         WHERE user_id = ? AND used = 0 ORDER BY created_at DESC LIMIT 1`
      )
      .get(user.id) as { id: string; code_hash: string; expires_at: string } | undefined;

    if (!tokenRow || tokenRow.code_hash !== hashResetCode(code)) {
      res.status(400).json({ error: 'Təsdiq kodu yanlışdır.' });
      return;
    }
    if (Date.now() > new Date(tokenRow.expires_at).getTime()) {
      res.status(400).json({ error: 'Təsdiq kodunun müddəti bitmişdir. Yeni kod tələb edin.' });
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE id = ?').run(tokenRow.id);

    res.json({ ok: true, message: 'Şifrəniz uğurla yeniləndi. İndi yeni şifrə ilə daxil ola bilərsiniz.' });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  router.patch('/auth/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const fullName = sanitizeText(req.body?.fullName, 120) || user.fullName;
    const phone =
      req.body?.phone !== undefined ? sanitizeText(req.body.phone, 40) : user.phone;
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Ad və soyad ən azı 2 simvol olmalıdır.' });
      return;
    }

    if (newPassword) {
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'Yeni şifrə ən azı 6 simvol olmalıdır.' });
        return;
      }
      const row = db
        .prepare('SELECT password_hash FROM users WHERE id = ?')
        .get(user.id) as { password_hash: string } | undefined;
      if (!row || !verifyPassword(currentPassword, row.password_hash)) {
        res.status(400).json({ error: 'Mövcud şifrə yanlışdır.' });
        return;
      }
      db.prepare('UPDATE users SET full_name = ?, phone = ?, password_hash = ? WHERE id = ?').run(
        fullName,
        phone,
        hashPassword(newPassword),
        user.id
      );
    } else {
      db.prepare('UPDATE users SET full_name = ?, phone = ? WHERE id = ?').run(
        fullName,
        phone,
        user.id
      );
    }

    res.json({ user: getPublicUserById(user.id) });
  });

  // --- DASHBOARD PAYLOAD (ROLE-SCOPED) ---

  router.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;

    let rawStudents: Array<Parameters<typeof mapStudentRow>[0]> = [];
    if (user.role === 'teacher') {
      rawStudents = db
        .prepare('SELECT * FROM students WHERE teacher_id = ? ORDER BY created_at DESC')
        .all(user.id) as Array<Parameters<typeof mapStudentRow>[0]>;
    } else if (user.role === 'parent') {
      rawStudents = db
        .prepare('SELECT * FROM students WHERE parent_id = ? ORDER BY created_at DESC')
        .all(user.id) as Array<Parameters<typeof mapStudentRow>[0]>;
    } else {
      rawStudents = db
        .prepare('SELECT * FROM students WHERE user_id = ? ORDER BY created_at DESC')
        .all(user.id) as Array<Parameters<typeof mapStudentRow>[0]>;
    }

    const teacherSettings =
      user.role === 'teacher' ? ensureTeacherNotificationSettings(user.id) : null;
    const daysThreshold = teacherSettings ? teacherSettings.daysBefore : 5;

    const teacherIds = [...new Set(rawStudents.map((s) => s.teacher_id))];
    const teacherNameMap = new Map<string, string>();
    if (teacherIds.length > 0) {
      const tPlaceholders = teacherIds.map(() => '?').join(',');
      const teacherRows = db
        .prepare(`SELECT id, full_name FROM users WHERE id IN (${tPlaceholders})`)
        .all(...teacherIds) as Array<{ id: string; full_name: string }>;
      for (const tr of teacherRows) {
        teacherNameMap.set(tr.id, tr.full_name);
      }
    }

    const students = rawStudents.map((s) => ({
      ...mapStudentRow(s, daysThreshold),
      teacherName: teacherNameMap.get(s.teacher_id) || '',
    }));
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const studentIds = students.map((s) => s.id);

    const placeholders = studentIds.map(() => '?').join(',');

    // Payments (teacher and parent only; protected from unrelated users)
    let payments: Array<{
      id: string;
      studentId: string;
      studentName: string;
      subject: string;
      parentEmail: string;
      teacherId: string;
      amount: number;
      dueDate: string;
      paidDate: string | null;
      status: PaymentStatus;
      note: string;
      createdAt: string;
    }> = [];

    if ((user.role === 'teacher' || user.role === 'parent') && studentIds.length > 0) {
      const paymentRows = db
        .prepare(`SELECT * FROM payments WHERE student_id IN (${placeholders}) ORDER BY due_date DESC`)
        .all(...studentIds) as Array<{
        id: string;
        student_id: string;
        teacher_id: string;
        amount: number;
        due_date: string;
        paid_date: string | null;
        status: PaymentStatus;
        note: string;
        created_at: string;
      }>;

      payments = paymentRows.map((p) => {
        const st = studentMap.get(p.student_id);
        let computedStatus: PaymentStatus = p.status;
        if (p.status !== 'paid') {
          computedStatus = diffDaysFromToday(p.due_date) < 0 ? 'overdue' : 'upcoming';
        }
        return {
          id: p.id,
          studentId: p.student_id,
          studentName: st?.fullName || '',
          subject: st?.subject || '',
          parentEmail: st?.parentEmail || '',
          teacherId: p.teacher_id,
          amount: p.amount,
          dueDate: p.due_date,
          paidDate: p.paid_date,
          status: computedStatus,
          note: p.note,
          createdAt: p.created_at,
        };
      });
    }

    // Lessons
    let lessons: Array<{
      id: string;
      studentId: string;
      studentName: string;
      teacherId: string;
      lessonDate: string;
      lessonTime: string;
      subject: string;
      topic: string;
      attendance: AttendanceStatus;
      notes: string;
      progressDelta: number;
      createdAt: string;
    }> = [];

    if (studentIds.length > 0) {
      const lessonRows = db
        .prepare(
          `SELECT * FROM lessons WHERE student_id IN (${placeholders}) ORDER BY lesson_date DESC, lesson_time DESC`
        )
        .all(...studentIds) as Array<{
        id: string;
        student_id: string;
        teacher_id: string;
        lesson_date: string;
        lesson_time: string;
        subject: string;
        topic: string;
        attendance: AttendanceStatus;
        notes: string;
        progress_delta: number;
        created_at: string;
      }>;

      lessons = lessonRows.map((l) => ({
        id: l.id,
        studentId: l.student_id,
        studentName: studentMap.get(l.student_id)?.fullName || '',
        teacherId: l.teacher_id,
        lessonDate: l.lesson_date,
        lessonTime: l.lesson_time,
        subject: l.subject,
        topic: l.topic,
        attendance: l.attendance,
        notes: l.notes,
        progressDelta: l.progress_delta,
        createdAt: l.created_at,
      }));
    }

    // Homework
    let homework: Array<{
      id: string;
      studentId: string;
      studentName: string;
      teacherId: string;
      lessonId: string | null;
      title: string;
      description: string;
      dueDate: string;
      status: HomeworkStatus;
      teacherFeedback: string;
      createdAt: string;
    }> = [];

    if (studentIds.length > 0) {
      const hwRows = db
        .prepare(`SELECT * FROM homework WHERE student_id IN (${placeholders}) ORDER BY due_date ASC`)
        .all(...studentIds) as Array<{
        id: string;
        student_id: string;
        teacher_id: string;
        lesson_id: string | null;
        title: string;
        description: string;
        due_date: string;
        status: HomeworkStatus;
        teacher_feedback: string;
        created_at: string;
      }>;

      homework = hwRows.map((h) => ({
        id: h.id,
        studentId: h.student_id,
        studentName: studentMap.get(h.student_id)?.fullName || '',
        teacherId: h.teacher_id,
        lessonId: h.lesson_id,
        title: h.title,
        description: h.description,
        dueDate: h.due_date,
        status: h.status,
        teacherFeedback: h.teacher_feedback,
        createdAt: h.created_at,
      }));
    }

    // Materials (role-scoped!)
    let materialRows: Array<{
      id: string;
      teacher_id: string;
      title: string;
      description: string;
      subject: string;
      topic: string;
      material_type: MaterialType;
      file_url: string;
      original_filename: string;
      file_size: number;
      target_type: MaterialTargetType;
      student_id: string | null;
      group_name: string;
      created_at: string;
    }> = [];

    if (user.role === 'teacher') {
      materialRows = db
        .prepare('SELECT * FROM materials WHERE teacher_id = ? ORDER BY created_at DESC')
        .all(user.id) as typeof materialRows;
    } else if (students.length > 0) {
      const teacherIds = [...new Set(students.map((s) => s.teacherId))];
      const tPlaceholders = teacherIds.map(() => '?').join(',');
      const allTeacherMaterials = db
        .prepare(`SELECT * FROM materials WHERE teacher_id IN (${tPlaceholders}) ORDER BY created_at DESC`)
        .all(...teacherIds) as typeof materialRows;

      const myGroups = new Set(students.map((s) => s.groupName).filter(Boolean));
      const myStudentIds = new Set(students.map((s) => s.id));
      const mySubjects = new Set(students.map((s) => s.subject));

      materialRows = allTeacherMaterials.filter((m) => {
        if (m.target_type === 'all') {
          return mySubjects.has(m.subject) || true;
        }
        if (m.target_type === 'student') {
          return Boolean(m.student_id && myStudentIds.has(m.student_id));
        }
        if (m.target_type === 'group') {
          return Boolean(m.group_name && myGroups.has(m.group_name));
        }
        return false;
      });
    }

    const materials = materialRows.map((m) => ({
      id: m.id,
      teacherId: m.teacher_id,
      title: m.title,
      description: m.description,
      subject: m.subject,
      topic: m.topic,
      materialType: m.material_type,
      fileUrl: m.file_url,
      originalFilename: m.original_filename,
      fileSize: m.file_size,
      targetType: m.target_type,
      studentId: m.student_id,
      studentName: m.student_id ? studentMap.get(m.student_id)?.fullName || '' : '',
      groupName: m.group_name,
      createdAt: m.created_at,
    }));

    // Notifications
    let notifRows: Array<{
      id: string;
      recipient_user_id: string | null;
      recipient_email: string;
      student_id: string | null;
      teacher_id: string;
      trigger_type: NotificationTriggerType;
      title: string;
      message: string;
      channel: 'in_app' | 'email' | 'both';
      email_status: 'sent' | 'failed' | 'skipped' | 'not_configured';
      email_error: string;
      is_read: number;
      created_at: string;
    }> = [];

    if (user.role === 'teacher') {
      notifRows = db
        .prepare('SELECT * FROM notifications WHERE teacher_id = ? ORDER BY created_at DESC LIMIT 60')
        .all(user.id) as typeof notifRows;
    } else {
      notifRows = db
        .prepare(
          `SELECT * FROM notifications
           WHERE recipient_user_id = ? OR lower(recipient_email) = ?
           ORDER BY created_at DESC LIMIT 60`
        )
        .all(user.id, user.email.toLowerCase()) as typeof notifRows;
    }

    const notifications = notifRows.map((n) => ({
      id: n.id,
      recipientUserId: n.recipient_user_id,
      recipientEmail: n.recipient_email,
      studentId: n.student_id,
      studentName: n.student_id ? studentMap.get(n.student_id)?.fullName || '' : '',
      teacherId: n.teacher_id,
      triggerType: n.trigger_type,
      title: n.title,
      message: n.message,
      channel: n.channel,
      emailStatus: n.email_status,
      emailError: n.email_error,
      isRead: n.is_read === 1,
      createdAt: n.created_at,
    }));

    const serviceStatus =
      user.role === 'teacher'
        ? {
            email: getEmailServiceStatus(),
            storage: getStorageServiceStatus(),
          }
        : null;

    let inviteCodes: InviteCodeRecord[] = [];
    if (user.role === 'teacher') {
      const inviteRows = db
        .prepare(
          `SELECT sic.*, s.full_name as student_name, u.full_name as used_by_name
           FROM student_invite_codes sic
           JOIN students s ON s.id = sic.student_id
           LEFT JOIN users u ON u.id = sic.used_by_user_id
           WHERE sic.teacher_id = ?
           ORDER BY sic.created_at DESC
           LIMIT 100`
        )
        .all(user.id) as Array<Parameters<typeof mapInviteCodeRow>[0]>;
      inviteCodes = inviteRows.map(mapInviteCodeRow);
    }

    res.json({
      user,
      students,
      payments,
      lessons,
      homework,
      materials,
      notifications,
      inviteCodes,
      notificationSettings: teacherSettings,
      serviceStatus,
    });
  });

  // --- DEDICATED SCOPED REST COLLECTION ENDPOINTS ---

  router.get('/students', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const raw = getScopedRawStudents(user);
    const threshold =
      user.role === 'teacher' ? ensureTeacherNotificationSettings(user.id).daysBefore : 5;
    res.json({ students: raw.map((s) => mapStudentRow(s, threshold)) });
  });

  router.get('/students/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const raw = getScopedRawStudents(user).find((s) => s.id === req.params.id);
    if (!raw) {
      res.status(404).json({ error: 'Şagird tapılmadı və ya bu məlumata icazəniz yoxdur.' });
      return;
    }
    const threshold =
      user.role === 'teacher' ? ensureTeacherNotificationSettings(user.id).daysBefore : 5;
    res.json({ student: mapStudentRow(raw, threshold) });
  });

  router.get(
    '/invite-codes',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const rows = db
        .prepare(
          `SELECT sic.*, s.full_name as student_name, u.full_name as used_by_name
           FROM student_invite_codes sic
           JOIN students s ON s.id = sic.student_id
           LEFT JOIN users u ON u.id = sic.used_by_user_id
           WHERE sic.teacher_id = ?
           ORDER BY sic.created_at DESC
           LIMIT 100`
        )
        .all(teacher.id) as Array<Parameters<typeof mapInviteCodeRow>[0]>;
      res.json({ inviteCodes: rows.map(mapInviteCodeRow) });
    }
  );

  // --- STUDENTS MANAGEMENT ---

  router.post(
    '/students',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const fullName = sanitizeText(req.body?.fullName, 120);
      const grade = sanitizeText(req.body?.grade, 40);
      const subject = sanitizeText(req.body?.subject, 80);
      const groupName = sanitizeText(req.body?.groupName, 80);
      const parentName = sanitizeText(req.body?.parentName, 120);
      const parentEmail = sanitizeText(req.body?.parentEmail, 160).toLowerCase();
      const studentEmail = sanitizeText(req.body?.studentEmail, 160).toLowerCase();
      const startDate = sanitizeText(req.body?.startDate, 20) || todayIsoDate();
      const scheduleSummary = sanitizeText(req.body?.scheduleSummary, 160);
      const monthlyFee = Number(req.body?.monthlyFee);
      const billingCycleDays = Number(req.body?.billingCycleDays || 30);
      const nextPaymentDate =
        sanitizeText(req.body?.nextPaymentDate, 20) || addDaysIsoDate(startDate, billingCycleDays);
      const teacherNotes = sanitizeText(req.body?.teacherNotes, 1000);
      const progressScore = Math.min(100, Math.max(0, Number(req.body?.progressScore ?? 70)));

      if (!fullName || !grade || !subject || !scheduleSummary) {
        res.status(400).json({
          error: 'Şagirdin adı, sinfi, fənni və dərs cədvəli mütləq doldurulmalıdır.',
        });
        return;
      }
      if (!isValidIsoDate(startDate) || !isValidIsoDate(nextPaymentDate)) {
        res.status(400).json({ error: 'Başlama və ödəniş tarixi YYYY-MM-DD formatında olmalıdır.' });
        return;
      }
      if (!Number.isFinite(monthlyFee) || monthlyFee <= 0) {
        res.status(400).json({ error: 'Aylıq ödəniş məbləği müsbət ədəd olmalıdır.' });
        return;
      }
      if (parentEmail && !isValidEmail(parentEmail)) {
        res.status(400).json({ error: 'Valideyn e-poçt ünvanı düzgün deyil.' });
        return;
      }
      if (studentEmail && !isValidEmail(studentEmail)) {
        res.status(400).json({ error: 'Şagird e-poçt ünvanı düzgün deyil.' });
        return;
      }

      const parentUser = parentEmail
        ? (db
            .prepare("SELECT id FROM users WHERE lower(email) = ? AND role = 'parent'")
            .get(parentEmail) as { id: string } | undefined)
        : undefined;
      const studentUser = studentEmail
        ? (db
            .prepare("SELECT id FROM users WHERE lower(email) = ? AND role = 'student'")
            .get(studentEmail) as { id: string } | undefined)
        : undefined;

      const studentId = crypto.randomUUID();
      const inviteCode = createUniqueInviteCode();
      const nowIso = new Date().toISOString();

      db.prepare(
        `INSERT INTO students
         (id, teacher_id, user_id, parent_id, full_name, grade, subject, group_name, parent_name, parent_email, student_email, start_date, schedule_summary, monthly_fee, billing_cycle_days, next_payment_date, teacher_notes, progress_score, invite_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        studentId,
        teacher.id,
        studentUser?.id || null,
        parentUser?.id || null,
        fullName,
        grade,
        subject,
        groupName || 'Fərdi',
        parentName,
        parentEmail,
        studentEmail,
        startDate,
        scheduleSummary,
        monthlyFee,
        Number.isFinite(billingCycleDays) && billingCycleDays > 0 ? billingCycleDays : 30,
        nextPaymentDate,
        teacherNotes,
        progressScore,
        inviteCode,
        nowIso
      );

      // Create initial single-use expiring invite code (72 hours)
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
      db.prepare(
        `INSERT INTO student_invite_codes
         (id, student_id, teacher_id, code, target_role, expires_at, used_at, used_by_user_id, used_by_role, revoked, created_at)
         VALUES (?, ?, ?, ?, 'any', ?, NULL, NULL, NULL, 0, ?)`
      ).run(crypto.randomUUID(), studentId, teacher.id, inviteCode, expiresAt, nowIso);

      // Create initial payment cycle record
      const initialPaymentStatus = diffDaysFromToday(nextPaymentDate) < 0 ? 'overdue' : 'upcoming';
      db.prepare(
        `INSERT INTO payments (id, student_id, teacher_id, amount, due_date, paid_date, status, note, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        studentId,
        teacher.id,
        monthlyFee,
        nextPaymentDate,
        initialPaymentStatus,
        'Cari ödəniş dövrü',
        nowIso
      );

      const created = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId) as Parameters<
        typeof mapStudentRow
      >[0];
      res.status(201).json({ student: mapStudentRow(created) });
    }
  );

  router.patch(
    '/students/:id',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const existing = db
        .prepare('SELECT * FROM students WHERE id = ? AND teacher_id = ?')
        .get(req.params.id, teacher.id) as Parameters<typeof mapStudentRow>[0] | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Şagird tapılmadı və ya bu profilə icazəniz yoxdur.' });
        return;
      }

      const fullName = sanitizeText(req.body?.fullName, 120) || existing.full_name;
      const grade = sanitizeText(req.body?.grade, 40) || existing.grade;
      const subject = sanitizeText(req.body?.subject, 80) || existing.subject;
      const groupName =
        req.body?.groupName !== undefined ? sanitizeText(req.body.groupName, 80) : existing.group_name;
      const parentName =
        req.body?.parentName !== undefined ? sanitizeText(req.body.parentName, 120) : existing.parent_name;
      const parentEmail =
        req.body?.parentEmail !== undefined
          ? sanitizeText(req.body.parentEmail, 160).toLowerCase()
          : existing.parent_email;
      const studentEmail =
        req.body?.studentEmail !== undefined
          ? sanitizeText(req.body.studentEmail, 160).toLowerCase()
          : existing.student_email;
      const scheduleSummary =
        sanitizeText(req.body?.scheduleSummary, 160) || existing.schedule_summary;
      const monthlyFee =
        req.body?.monthlyFee !== undefined ? Number(req.body.monthlyFee) : existing.monthly_fee;
      const billingCycleDays =
        req.body?.billingCycleDays !== undefined
          ? Number(req.body.billingCycleDays)
          : existing.billing_cycle_days;
      const nextPaymentDate =
        sanitizeText(req.body?.nextPaymentDate, 20) || existing.next_payment_date;
      const teacherNotes =
        req.body?.teacherNotes !== undefined
          ? sanitizeText(req.body.teacherNotes, 1000)
          : existing.teacher_notes;
      const progressScore =
        req.body?.progressScore !== undefined
          ? Math.min(100, Math.max(0, Number(req.body.progressScore)))
          : existing.progress_score;

      if (!isValidIsoDate(nextPaymentDate)) {
        res.status(400).json({ error: 'Növbəti ödəniş tarixi YYYY-MM-DD formatında olmalıdır.' });
        return;
      }
      if (!Number.isFinite(monthlyFee) || monthlyFee <= 0) {
        res.status(400).json({ error: 'Aylıq ödəniş məbləği müsbət olmalıdır.' });
        return;
      }

      let parentId = existing.parent_id;
      if (parentEmail && parentEmail !== existing.parent_email) {
        const matchedParent = db
          .prepare("SELECT id FROM users WHERE lower(email) = ? AND role = 'parent'")
          .get(parentEmail) as { id: string } | undefined;
        parentId = matchedParent?.id || null;
      }

      let userId = existing.user_id;
      if (studentEmail && studentEmail !== existing.student_email) {
        const matchedStudent = db
          .prepare("SELECT id FROM users WHERE lower(email) = ? AND role = 'student'")
          .get(studentEmail) as { id: string } | undefined;
        userId = matchedStudent?.id || null;
      }

      db.prepare(
        `UPDATE students SET
         full_name = ?, grade = ?, subject = ?, group_name = ?, parent_name = ?, parent_email = ?, student_email = ?,
         parent_id = ?, user_id = ?, schedule_summary = ?, monthly_fee = ?, billing_cycle_days = ?, next_payment_date = ?,
         teacher_notes = ?, progress_score = ?
         WHERE id = ? AND teacher_id = ?`
      ).run(
        fullName,
        grade,
        subject,
        groupName,
        parentName,
        parentEmail,
        studentEmail,
        parentId,
        userId,
        scheduleSummary,
        monthlyFee,
        Number.isFinite(billingCycleDays) && billingCycleDays > 0 ? billingCycleDays : 30,
        nextPaymentDate,
        teacherNotes,
        progressScore,
        existing.id,
        teacher.id
      );

      // Update unpaid upcoming payment record if amount or due date changed
      db.prepare(
        `UPDATE payments SET amount = ?, due_date = ?
         WHERE student_id = ? AND status != 'paid'`
      ).run(monthlyFee, nextPaymentDate, existing.id);

      const updated = db.prepare('SELECT * FROM students WHERE id = ?').get(existing.id) as Parameters<
        typeof mapStudentRow
      >[0];
      res.json({ student: mapStudentRow(updated) });
    }
  );

  router.delete(
    '/students/:id',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const result = db
        .prepare('DELETE FROM students WHERE id = ? AND teacher_id = ?')
        .run(req.params.id, teacher.id);

      if (result.changes === 0) {
        res.status(404).json({ error: 'Şagird tapılmadı.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  router.post(
    '/students/:id/regenerate-invite',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const existing = db
        .prepare('SELECT id FROM students WHERE id = ? AND teacher_id = ?')
        .get(req.params.id, teacher.id) as { id: string } | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Şagird tapılmadı.' });
        return;
      }

      const rawRole = req.body?.targetRole;
      const targetRole: InviteTargetRole =
        rawRole === 'student' || rawRole === 'parent' || rawRole === 'any' ? rawRole : 'any';
      const ttlHours = Number(req.body?.ttlHours ?? 72);

      const invite = createStudentInviteCodeRecord({
        studentId: existing.id,
        teacherId: teacher.id,
        targetRole,
        ttlHours,
      });

      const updated = db.prepare('SELECT * FROM students WHERE id = ?').get(existing.id) as Parameters<
        typeof mapStudentRow
      >[0];
      res.json({ student: mapStudentRow(updated), invite });
    }
  );

  router.post(
    '/invite-codes',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const studentId = sanitizeText(req.body?.studentId, 80);
      const rawRole = req.body?.targetRole;
      const targetRole: InviteTargetRole =
        rawRole === 'student' || rawRole === 'parent' || rawRole === 'any' ? rawRole : 'any';
      const ttlHours = Number(req.body?.ttlHours ?? 72);
      const sendViaEmail = Boolean(req.body?.sendEmail);

      const student = db
        .prepare('SELECT * FROM students WHERE id = ? AND teacher_id = ?')
        .get(studentId, teacher.id) as Parameters<typeof mapStudentRow>[0] | undefined;

      if (!student) {
        res.status(404).json({ error: 'Şagird tapılmadı.' });
        return;
      }

      const invite = createStudentInviteCodeRecord({
        studentId: student.id,
        teacherId: teacher.id,
        targetRole,
        ttlHours,
      });

      let emailStatus: 'sent' | 'failed' | 'skipped' | 'not_configured' = 'skipped';
      let emailError = '';

      if (sendViaEmail) {
        const recipientEmail =
          targetRole === 'student'
            ? student.student_email
            : targetRole === 'parent'
            ? student.parent_email
            : student.parent_email || student.student_email;

        if (!recipientEmail) {
          emailStatus = 'failed';
          emailError = 'Seçilən istifadəçi üçün e-poçt ünvanı qeyd edilməyib.';
        } else {
          const roleText =
            targetRole === 'student'
              ? 'şagird'
              : targetRole === 'parent'
              ? 'valideyn'
              : 'valideyn / şagird';
          const emailRes = await sendEmail({
            to: recipientEmail,
            subject: `DərsYolu — ${student.full_name} üçün dəvət kodu`,
            text: `Salam,\n\nMüəllim ${teacher.fullName} sizi DərsYolu platformasında ${student.full_name} (${student.subject}) profilinə ${roleText} kimi qoşulmağa dəvət edir.\n\n1 dəfəlik dəvət kodunuz: ${invite.code}\nEtibarlılıq müddəti: ${new Date(
              invite.expiresAt
            ).toLocaleString('az-AZ')}\n\nQeydiyyat zamanı və ya hesab daxilində bu kodu daxil edə bilərsiniz.`,
          });
          emailStatus = emailRes.status;
          emailError = emailRes.error;
        }
      }

      res.status(201).json({ invite, emailStatus, emailError });
    }
  );

  router.patch(
    '/invite-codes/:id/revoke',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const result = db
        .prepare(
          `UPDATE student_invite_codes SET revoked = 1
           WHERE id = ? AND teacher_id = ? AND used_at IS NULL`
        )
        .run(req.params.id, teacher.id);

      if (result.changes === 0) {
        res.status(404).json({ error: 'Aktiv dəvət kodu tapılmadı və ya artıq istifadə olunub.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  router.post(
    '/students/link',
    requireAuth,
    requireRole('parent', 'student'),
    (req: AuthenticatedRequest, res: Response) => {
      const user = req.authUser!;
      const inviteCode = sanitizeText(req.body?.inviteCode, 32).toUpperCase();
      if (!inviteCode) {
        res.status(400).json({ error: 'Dəvət kodunu daxil edin.' });
        return;
      }

      const role = user.role as 'parent' | 'student';
      let validated: ReturnType<typeof validateInviteCodeForRole>;
      try {
        validated = validateInviteCodeForRole(inviteCode, role, user.id);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Dəvət kodu etibarsızdır.',
        });
        return;
      }

      try {
        const linkTx = db.transaction(() => {
          markInviteCodeUsedAndLink({
            inviteId: validated.inviteRow.id,
            studentId: validated.studentRow.id,
            userId: user.id,
            userRole: role,
            fullName: user.fullName,
            email: user.email,
          });
        });
        linkTx();
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Profil bağlana bilmədi.',
        });
        return;
      }

      const updated = db.prepare('SELECT * FROM students WHERE id = ?').get(validated.studentRow.id) as Parameters<
        typeof mapStudentRow
      >[0];
      res.json({ student: mapStudentRow(updated) });
    }
  );

  // --- PAYMENTS ---

  router.post(
    '/payments/:studentId/mark-paid',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const student = db
        .prepare('SELECT * FROM students WHERE id = ? AND teacher_id = ?')
        .get(req.params.studentId, teacher.id) as Parameters<typeof mapStudentRow>[0] | undefined;

      if (!student) {
        res.status(404).json({ error: 'Şagird tapılmadı.' });
        return;
      }

      const paidDate = sanitizeText(req.body?.paidDate, 20) || todayIsoDate();
      if (!isValidIsoDate(paidDate)) {
        res.status(400).json({ error: 'Ödəniş tarixi YYYY-MM-DD formatında olmalıdır.' });
        return;
      }
      const note = sanitizeText(req.body?.note, 300) || 'Ödəniş müəllim tərəfindən təsdiqləndi';
      const customAmount = req.body?.amount !== undefined ? Number(req.body.amount) : student.monthly_fee;
      const amount = Number.isFinite(customAmount) && customAmount > 0 ? customAmount : student.monthly_fee;
      const nowIso = new Date().toISOString();

      const openPayment = db
        .prepare(
          `SELECT id FROM payments WHERE student_id = ? AND status != 'paid' ORDER BY due_date ASC LIMIT 1`
        )
        .get(student.id) as { id: string } | undefined;

      if (openPayment) {
        db.prepare(
          `UPDATE payments SET status = 'paid', paid_date = ?, amount = ?, note = ? WHERE id = ?`
        ).run(paidDate, amount, note, openPayment.id);
      } else {
        db.prepare(
          `INSERT INTO payments (id, student_id, teacher_id, amount, due_date, paid_date, status, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, ?)`
        ).run(crypto.randomUUID(), student.id, teacher.id, amount, student.next_payment_date, paidDate, note, nowIso);
      }

      // Advance next payment date
      const baseForNext =
        student.next_payment_date >= paidDate ? student.next_payment_date : paidDate;
      const nextDueDate = addDaysIsoDate(baseForNext, student.billing_cycle_days || 30);

      db.prepare('UPDATE students SET next_payment_date = ? WHERE id = ?').run(nextDueDate, student.id);

      // Schedule next cycle record
      db.prepare(
        `INSERT INTO payments (id, student_id, teacher_id, amount, due_date, paid_date, status, note, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'upcoming', ?, ?)`
      ).run(
        crypto.randomUUID(),
        student.id,
        teacher.id,
        student.monthly_fee,
        nextDueDate,
        'Növbəti ödəniş dövrü',
        nowIso
      );

      // Notify linked parent in-app
      if (student.parent_id || student.parent_email) {
        db.prepare(
          `INSERT INTO notifications
           (id, recipient_user_id, recipient_email, student_id, teacher_id, trigger_type, title, message, channel, email_status, email_error, is_read, created_at)
           VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, 'in_app', 'skipped', '', 0, ?)`
        ).run(
          crypto.randomUUID(),
          student.parent_id,
          student.parent_email,
          student.id,
          teacher.id,
          'Ödəniş təsdiqləndi',
          `${student.full_name} üçün ${amount} AZN məbləğində ödəniş (${paidDate}) ödənildi kimi qeyd edildi. Növbəti ödəniş tarixi: ${nextDueDate}.`,
          nowIso
        );
      }

      res.json({ ok: true, nextPaymentDate: nextDueDate });
    }
  );

  // --- NOTIFICATION SETTINGS & REMINDER EXECUTION ---

  router.put(
    '/notification-settings',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      ensureTeacherNotificationSettings(teacher.id);

      const daysBefore = Math.min(30, Math.max(1, Number(req.body?.daysBefore ?? 3)));
      const sendHour = sanitizeText(req.body?.sendHour, 10) || '09:00';
      const sendOnDueDay = req.body?.sendOnDueDay ? 1 : 0;
      const sendWhenOverdue = req.body?.sendWhenOverdue ? 1 : 0;
      const templateBefore = sanitizeText(req.body?.templateBefore, 600);
      const templateDueDay = sanitizeText(req.body?.templateDueDay, 600);
      const templateOverdue = sanitizeText(req.body?.templateOverdue, 600);

      if (!templateBefore || !templateDueDay || !templateOverdue) {
        res.status(400).json({ error: 'Bütün bildiriş mətn şablonları doldurulmalıdır.' });
        return;
      }

      const updatedAt = new Date().toISOString();
      db.prepare(
        `UPDATE notification_settings SET
         days_before = ?, send_hour = ?, send_on_due_day = ?, send_when_overdue = ?,
         template_before = ?, template_due_day = ?, template_overdue = ?, updated_at = ?
         WHERE teacher_id = ?`
      ).run(
        daysBefore,
        sendHour,
        sendOnDueDay,
        sendWhenOverdue,
        templateBefore,
        templateDueDay,
        templateOverdue,
        updatedAt,
        teacher.id
      );

      res.json({ settings: ensureTeacherNotificationSettings(teacher.id) });
    }
  );

  router.post(
    '/notifications/run-reminders',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const summary = await runPaymentRemindersForTeacher(teacher.id, { respectSendHour: false });

      res.json({
        ok: true,
        ...summary,
      });
    }
  );

  router.post(
    '/notifications/manual',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const studentId = sanitizeText(req.body?.studentId, 80);
      const title = sanitizeText(req.body?.title, 160) || 'Ödəniş xatırlatması';
      const customMessage = sanitizeText(req.body?.message, 800);
      const sendEmailToo = req.body?.sendEmail !== false;

      const student = db
        .prepare('SELECT * FROM students WHERE id = ? AND teacher_id = ?')
        .get(studentId, teacher.id) as Parameters<typeof mapStudentRow>[0] | undefined;

      if (!student) {
        res.status(404).json({ error: 'Şagird tapılmadı.' });
        return;
      }

      const message =
        customMessage ||
        `Hörmətli ${student.parent_name || 'valideyn'}, ${student.full_name} üçün ${student.next_payment_date} tarixli ${student.monthly_fee} AZN ödəniş haqqında xatırlatma.`;

      let emailStatus: 'sent' | 'failed' | 'skipped' | 'not_configured' = 'skipped';
      let emailError = '';

      if (sendEmailToo) {
        if (!student.parent_email) {
          emailStatus = 'failed';
          emailError = 'Valideynin e-poçt ünvanı qeyd edilməyib.';
        } else {
          const emailRes = await sendEmail({
            to: student.parent_email,
            subject: `DərsYolu — ${title}`,
            text: message,
          });
          emailStatus = emailRes.status;
          emailError = emailRes.error;
        }
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO notifications
         (id, recipient_user_id, recipient_email, student_id, teacher_id, trigger_type, title, message, channel, email_status, email_error, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?, 0, ?)`
      ).run(
        crypto.randomUUID(),
        student.parent_id,
        student.parent_email,
        student.id,
        teacher.id,
        title,
        message,
        sendEmailToo ? 'both' : 'in_app',
        emailStatus,
        emailError,
        nowIso
      );

      res.json({
        ok: true,
        emailStatus,
        emailError,
      });
    }
  );

  router.patch('/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    db.prepare(
      `UPDATE notifications SET is_read = 1
       WHERE is_read = 0 AND (teacher_id = ? OR recipient_user_id = ? OR lower(recipient_email) = ?)`
    ).run(user.id, user.id, user.email.toLowerCase());
    res.json({ ok: true });
  });

  router.patch('/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const result = db
      .prepare(
        `UPDATE notifications SET is_read = 1
         WHERE id = ? AND (teacher_id = ? OR recipient_user_id = ? OR lower(recipient_email) = ?)`
      )
      .run(req.params.id, user.id, user.id, user.email.toLowerCase());

    if (result.changes === 0) {
      res.status(404).json({ error: 'Bildiriş tapılmadı.' });
      return;
    }
    res.json({ ok: true });
  });

  // --- LESSONS & HOMEWORK ---

  router.post(
    '/lessons',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const studentId = sanitizeText(req.body?.studentId, 80);
      const lessonDate = sanitizeText(req.body?.lessonDate, 20) || todayIsoDate();
      const lessonTime = sanitizeText(req.body?.lessonTime, 10) || '16:00';
      const subject = sanitizeText(req.body?.subject, 80);
      const topic = sanitizeText(req.body?.topic, 200);
      const attendance = req.body?.attendance as AttendanceStatus;
      const notes = sanitizeText(req.body?.notes, 1000);
      const progressDelta = Math.min(20, Math.max(-20, Number(req.body?.progressDelta ?? 0)));

      const student = db
        .prepare('SELECT * FROM students WHERE id = ? AND teacher_id = ?')
        .get(studentId, teacher.id) as Parameters<typeof mapStudentRow>[0] | undefined;

      if (!student) {
        res.status(404).json({ error: 'Şagird tapılmadı.' });
        return;
      }
      if (!isValidIsoDate(lessonDate)) {
        res.status(400).json({ error: 'Dərs tarixi YYYY-MM-DD formatında olmalıdır.' });
        return;
      }
      if (!topic) {
        res.status(400).json({ error: 'Dərsin mövzusu qeyd edilməlidir.' });
        return;
      }
      if (!['present', 'absent', 'late', 'planned'].includes(attendance)) {
        res.status(400).json({ error: 'Davamiyyət statusu düzgün seçilməyib.' });
        return;
      }

      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO lessons (id, student_id, teacher_id, lesson_date, lesson_time, subject, topic, attendance, notes, progress_delta, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        student.id,
        teacher.id,
        lessonDate,
        lessonTime,
        subject || student.subject,
        topic,
        attendance,
        notes,
        Number.isFinite(progressDelta) ? progressDelta : 0,
        nowIso
      );

      if (attendance !== 'planned' && Number.isFinite(progressDelta) && progressDelta !== 0) {
        const nextScore = Math.min(100, Math.max(0, student.progress_score + progressDelta));
        db.prepare('UPDATE students SET progress_score = ? WHERE id = ?').run(nextScore, student.id);
      }

      res.status(201).json({ ok: true, id });
    }
  );

  router.patch(
    '/lessons/:id',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const existing = db
        .prepare('SELECT * FROM lessons WHERE id = ? AND teacher_id = ?')
        .get(req.params.id, teacher.id) as { id: string; attendance: AttendanceStatus; notes: string; topic: string } | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Dərs qeydi tapılmadı.' });
        return;
      }

      const attendance = (req.body?.attendance as AttendanceStatus) || existing.attendance;
      const notes = req.body?.notes !== undefined ? sanitizeText(req.body.notes, 1000) : existing.notes;
      const topic = sanitizeText(req.body?.topic, 200) || existing.topic;

      if (!['present', 'absent', 'late', 'planned'].includes(attendance)) {
        res.status(400).json({ error: 'Davamiyyət statusu düzgün deyil.' });
        return;
      }

      db.prepare('UPDATE lessons SET attendance = ?, notes = ?, topic = ? WHERE id = ?').run(
        attendance,
        notes,
        topic,
        existing.id
      );
      res.json({ ok: true });
    }
  );

  router.delete(
    '/lessons/:id',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const result = db
        .prepare('DELETE FROM lessons WHERE id = ? AND teacher_id = ?')
        .run(req.params.id, teacher.id);

      if (result.changes === 0) {
        res.status(404).json({ error: 'Dərs qeydi tapılmadı.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  router.post(
    '/homework',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const studentId = sanitizeText(req.body?.studentId, 80);
      const title = sanitizeText(req.body?.title, 180);
      const description = sanitizeText(req.body?.description, 800);
      const dueDate = sanitizeText(req.body?.dueDate, 20) || addDaysIsoDate(todayIsoDate(), 3);

      const student = db
        .prepare('SELECT id FROM students WHERE id = ? AND teacher_id = ?')
        .get(studentId, teacher.id);
      if (!student) {
        res.status(404).json({ error: 'Şagird tapılmadı.' });
        return;
      }
      if (!isValidIsoDate(dueDate)) {
        res.status(400).json({ error: 'Son təhvil tarixi YYYY-MM-DD formatında olmalıdır.' });
        return;
      }
      if (!title) {
        res.status(400).json({ error: 'Ev tapşırığının başlığı daxil edilməlidir.' });
        return;
      }

      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO homework (id, student_id, teacher_id, lesson_id, title, description, due_date, status, teacher_feedback, created_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, 'pending', '', ?)`
      ).run(id, studentId, teacher.id, title, description, dueDate, new Date().toISOString());

      res.status(201).json({ ok: true, id });
    }
  );

  router.delete(
    '/homework/:id',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const result = db
        .prepare('DELETE FROM homework WHERE id = ? AND teacher_id = ?')
        .run(req.params.id, teacher.id);

      if (result.changes === 0) {
        res.status(404).json({ error: 'Ev tapşırığı tapılmadı.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  router.patch('/homework/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const hw = db
      .prepare(
        `SELECT h.*, s.user_id as student_user_id FROM homework h
         JOIN students s ON s.id = h.student_id
         WHERE h.id = ?`
      )
      .get(req.params.id) as
      | {
          id: string;
          teacher_id: string;
          student_user_id: string | null;
          status: HomeworkStatus;
          teacher_feedback: string;
        }
      | undefined;

    if (!hw) {
      res.status(404).json({ error: 'Ev tapşırığı tapılmadı.' });
      return;
    }

    const isTeacherOwner = user.role === 'teacher' && hw.teacher_id === user.id;
    const isLinkedStudent = user.role === 'student' && hw.student_user_id === user.id;

    if (!isTeacherOwner && !isLinkedStudent) {
      res.status(403).json({ error: 'Bu tapşırığı yeniləmək üçün icazəniz yoxdur.' });
      return;
    }

    const nextStatus = req.body?.status as HomeworkStatus;
    if (!['pending', 'in_progress', 'completed'].includes(nextStatus)) {
      res.status(400).json({ error: 'Tapşırıq statusu düzgün deyil.' });
      return;
    }

    const feedback =
      isTeacherOwner && req.body?.teacherFeedback !== undefined
        ? sanitizeText(req.body.teacherFeedback, 500)
        : hw.teacher_feedback;

    db.prepare('UPDATE homework SET status = ?, teacher_feedback = ? WHERE id = ?').run(
      nextStatus,
      feedback,
      hw.id
    );
    res.json({ ok: true });
  });

  // --- MATERIALS & FILE UPLOAD SERVICE ---

  router.post(
    '/upload',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      uploadMiddleware.single('file')(req, res, async (err: unknown) => {
        if (err) {
          const message =
            err instanceof Error
              ? err.message.includes('File too large')
                ? `Fayl ölçüsü icazə verilən maksimum həddi (${getMaxUploadMb()} MB) aşır.`
                : err.message
              : 'Fayl yüklənərkən xəta baş verdi.';
          res.status(400).json({ error: message });
          return;
        }

        if (!req.file) {
          res.status(400).json({ error: 'Yükləmək üçün fayl seçilməyib.' });
          return;
        }

        const webhookRes = await forwardFileToWebhookIfEnabled(
          req.file.path,
          req.file.originalname,
          req.file.mimetype
        );
        if (webhookRes.error) {
          // Clean up temp file if webhook failed
          fs.unlink(req.file.path, () => {});
          res.status(502).json({ error: webhookRes.error });
          return;
        }

        res.status(201).json({
          fileUrl: webhookRes.externalUrl || `/api/uploads/${req.file.filename}`,
          originalFilename: req.file.originalname,
          fileSize: req.file.size,
        });
      });
    }
  );

  router.get('/uploads/:filename', requireUploadAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const filename = req.params.filename;
    const safePath = resolveSafeStoredFile(filename);

    if (!safePath) {
      res.status(404).json({ error: 'Fayl tapılmadı.' });
      return;
    }

    const expectedUrl = `/api/uploads/${filename}`;
    const mat = db
      .prepare('SELECT * FROM materials WHERE file_url = ? LIMIT 1')
      .get(expectedUrl) as
      | {
          teacher_id: string;
          target_type: MaterialTargetType;
          student_id: string | null;
          group_name: string;
          original_filename: string;
        }
      | undefined;

    if (!mat) {
      res.status(404).json({ error: 'Bu fayl üzrə material qeydi tapılmadı.' });
      return;
    }

    // RBAC check on file download (no dynamic SQL interpolation)
    let allowed = false;
    if (user.role === 'teacher' && mat.teacher_id === user.id) {
      allowed = true;
    } else if (user.role === 'parent' || user.role === 'student') {
      const linkedStudents =
        user.role === 'parent'
          ? (db
              .prepare('SELECT id, teacher_id, group_name FROM students WHERE parent_id = ?')
              .all(user.id) as Array<{ id: string; teacher_id: string; group_name: string }>)
          : (db
              .prepare('SELECT id, teacher_id, group_name FROM students WHERE user_id = ?')
              .all(user.id) as Array<{ id: string; teacher_id: string; group_name: string }>);

      allowed = linkedStudents.some((st) => {
        if (st.teacher_id !== mat.teacher_id) return false;
        if (mat.target_type === 'all') return true;
        if (mat.target_type === 'student') return mat.student_id === st.id;
        if (mat.target_type === 'group') return Boolean(mat.group_name && st.group_name === mat.group_name);
        return false;
      });
    }

    if (!allowed) {
      res.status(403).json({ error: 'Bu faylı yükləmək üçün icazəniz yoxdur.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(safePath);
  });

  router.post(
    '/materials',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const title = sanitizeText(req.body?.title, 180);
      const description = sanitizeText(req.body?.description, 600);
      const subject = sanitizeText(req.body?.subject, 80);
      const topic = sanitizeText(req.body?.topic, 120);
      const materialType = req.body?.materialType as MaterialType;
      const fileUrl = sanitizeText(req.body?.fileUrl, 600);
      const originalFilename = sanitizeText(req.body?.originalFilename, 200);
      const fileSize = Math.max(0, Number(req.body?.fileSize ?? 0));
      const targetType = req.body?.targetType as MaterialTargetType;
      const studentId = sanitizeText(req.body?.studentId, 80) || null;
      const groupName = sanitizeText(req.body?.groupName, 80);

      if (!title || !subject || !topic) {
        res.status(400).json({ error: 'Materialın adı, fənni və mövzusu daxil edilməlidir.' });
        return;
      }
      if (!['pdf', 'image', 'video', 'presentation', 'link', 'other'].includes(materialType)) {
        res.status(400).json({ error: 'Material növü düzgün seçilməyib.' });
        return;
      }
      if (!['student', 'group', 'all'].includes(targetType)) {
        res.status(400).json({ error: 'Paylaşım hədəfi düzgün seçilməyib.' });
        return;
      }
      if (!fileUrl) {
        res.status(400).json({ error: 'Fayl yükləyin və ya etibarlı keçid ünvanı əlavə edin.' });
        return;
      }
      if (!fileUrl.startsWith('/api/uploads/') && !isValidSafeExternalUrl(fileUrl)) {
        res.status(400).json({ error: 'Keçid ünvanı yalnız HTTP/HTTPS formatında ola bilər.' });
        return;
      }
      if (targetType === 'student') {
        const ownsStudent = db
          .prepare('SELECT id FROM students WHERE id = ? AND teacher_id = ?')
          .get(studentId, teacher.id);
        if (!ownsStudent) {
          res.status(400).json({ error: 'Seçilən şagird tapılmadı.' });
          return;
        }
      }

      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();

      db.prepare(
        `INSERT INTO materials
         (id, teacher_id, title, description, subject, topic, material_type, file_url, original_filename, file_size, target_type, student_id, group_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        teacher.id,
        title,
        description,
        subject,
        topic,
        materialType,
        fileUrl,
        originalFilename,
        Number.isFinite(fileSize) ? fileSize : 0,
        targetType,
        targetType === 'student' ? studentId : null,
        targetType === 'group' ? groupName : '',
        nowIso
      );

      // Create in-app notifications for targeted student/parent users
      let recipients: Array<{ id: string; user_id: string | null; parent_id: string | null }> = [];
      if (targetType === 'student' && studentId) {
        recipients = db
          .prepare('SELECT id, user_id, parent_id FROM students WHERE id = ? AND teacher_id = ?')
          .all(studentId, teacher.id) as typeof recipients;
      } else if (targetType === 'group' && groupName) {
        recipients = db
          .prepare('SELECT id, user_id, parent_id FROM students WHERE group_name = ? AND teacher_id = ?')
          .all(groupName, teacher.id) as typeof recipients;
      } else if (targetType === 'all') {
        recipients = db
          .prepare('SELECT id, user_id, parent_id FROM students WHERE teacher_id = ?')
          .all(teacher.id) as typeof recipients;
      }

      const insertNotif = db.prepare(
        `INSERT INTO notifications
         (id, recipient_user_id, recipient_email, student_id, teacher_id, trigger_type, title, message, channel, email_status, email_error, is_read, created_at)
         VALUES (?, ?, '', ?, ?, 'material', ?, ?, 'in_app', 'skipped', '', 0, ?)`
      );

      for (const r of recipients) {
        if (r.user_id) {
          insertNotif.run(
            crypto.randomUUID(),
            r.user_id,
            r.id,
            teacher.id,
            'Yeni dərs materialı',
            `${teacher.fullName} "${title}" (${subject} · ${topic}) materialını paylaşdı.`,
            nowIso
          );
        }
        if (r.parent_id) {
          insertNotif.run(
            crypto.randomUUID(),
            r.parent_id,
            r.id,
            teacher.id,
            'Yeni dərs materialı',
            `${teacher.fullName} "${title}" (${subject} · ${topic}) materialını paylaşdı.`,
            nowIso
          );
        }
      }

      res.status(201).json({ ok: true, id });
    }
  );

  router.delete(
    '/materials/:id',
    requireAuth,
    requireRole('teacher'),
    (req: AuthenticatedRequest, res: Response) => {
      const teacher = req.authUser!;
      const existing = db
        .prepare('SELECT id, file_url FROM materials WHERE id = ? AND teacher_id = ?')
        .get(req.params.id, teacher.id) as { id: string; file_url: string } | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Material tapılmadı.' });
        return;
      }

      db.prepare('DELETE FROM materials WHERE id = ? AND teacher_id = ?').run(
        existing.id,
        teacher.id
      );

      // Remove unreferenced local upload from disk
      if (existing.file_url.startsWith('/api/uploads/')) {
        const refCount = db
          .prepare('SELECT COUNT(*) as cnt FROM materials WHERE file_url = ?')
          .get(existing.file_url) as { cnt: number };
        if (refCount.cnt === 0) {
          const filename = existing.file_url.slice('/api/uploads/'.length);
          const safePath = resolveSafeStoredFile(filename);
          if (safePath) {
            fs.unlink(safePath, () => {});
          }
        }
      }

      res.json({ ok: true });
    }
  );

  // API 404 JSON catch-all
  router.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Axtarılan API ünvanı tapılmadı.' });
  });

  return router;
}
