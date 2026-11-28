import crypto from 'node:crypto';
import {
  db,
  diffDaysFromToday,
  ensureTeacherNotificationSettings,
  mapStudentRow,
  todayIsoDate,
} from '../db.ts';
import { sendEmail } from './emailService.ts';
import type { NotificationTriggerType } from '../../src/types/domain.ts';

function formatTemplate(
  template: string,
  vars: { parentName: string; studentName: string; amount: number; dueDate: string }
): string {
  return template
    .replaceAll('{valideyn}', vars.parentName || 'Hörmətli valideyn')
    .replaceAll('{sagird}', vars.studentName)
    .replaceAll('{mebleg}', String(vars.amount))
    .replaceAll('{tarix}', vars.dueDate);
}

function getCurrentLocalHm(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export interface RunRemindersSummary {
  createdCount: number;
  skippedDuplicateCount: number;
  emailSentCount: number;
  emailFailedCount: number;
  notConfiguredCount: number;
  errors: string[];
}

export async function runPaymentRemindersForTeacher(
  teacherId: string,
  options: { respectSendHour?: boolean } = {}
): Promise<RunRemindersSummary> {
  const settings = ensureTeacherNotificationSettings(teacherId);

  if (options.respectSendHour) {
    const nowHm = getCurrentLocalHm();
    const targetHm = /^\d{2}:\d{2}$/.test(settings.sendHour) ? settings.sendHour : '09:00';
    if (nowHm < targetHm) {
      return {
        createdCount: 0,
        skippedDuplicateCount: 0,
        emailSentCount: 0,
        emailFailedCount: 0,
        notConfiguredCount: 0,
        errors: [],
      };
    }
  }

  const students = db
    .prepare('SELECT * FROM students WHERE teacher_id = ?')
    .all(teacherId) as Array<Parameters<typeof mapStudentRow>[0]>;

  const today = todayIsoDate();
  const nowIso = new Date().toISOString();
  let createdCount = 0;
  let skippedDuplicateCount = 0;
  let emailSentCount = 0;
  let emailFailedCount = 0;
  let notConfiguredCount = 0;
  const errors: string[] = [];

  const checkExistingToday = db.prepare(
    `SELECT id FROM notifications
     WHERE student_id = ? AND trigger_type = ? AND substr(created_at, 1, 10) = ?
     LIMIT 1`
  );

  for (const s of students) {
    const diff = diffDaysFromToday(s.next_payment_date);
    let triggerType: NotificationTriggerType | null = null;
    let title = '';
    let template = '';

    if (diff < 0 && settings.sendWhenOverdue) {
      triggerType = 'overdue';
      title = `Gecikmiş ödəniş (${Math.abs(diff)} gün)`;
      template = settings.templateOverdue;
    } else if (diff === 0 && settings.sendOnDueDay) {
      triggerType = 'due_day';
      title = 'Bu gün ödəniş günüdür';
      template = settings.templateDueDay;
    } else if (diff > 0 && diff <= settings.daysBefore) {
      triggerType = 'before_due';
      title = `Ödəniş xatırlatması (${diff} gün qalıb)`;
      template = settings.templateBefore;
    }

    if (!triggerType) {
      continue;
    }

    // Prevent duplicate reminders for the same student and trigger type on the same day
    const existingToday = checkExistingToday.get(s.id, triggerType, today) as
      | { id: string }
      | undefined;
    if (existingToday) {
      skippedDuplicateCount += 1;
      continue;
    }

    const message = formatTemplate(template, {
      parentName: s.parent_name,
      studentName: s.full_name,
      amount: s.monthly_fee,
      dueDate: s.next_payment_date,
    });

    let emailStatus: 'sent' | 'failed' | 'skipped' | 'not_configured' = 'skipped';
    let emailError = '';

    if (s.parent_email) {
      const emailRes = await sendEmail({
        to: s.parent_email,
        subject: `DərsYolu — ${title} (${s.full_name})`,
        text: message,
      });
      emailStatus = emailRes.status;
      emailError = emailRes.error;
      if (emailRes.ok) {
        emailSentCount += 1;
      } else if (emailRes.status === 'not_configured') {
        notConfiguredCount += 1;
      } else {
        emailFailedCount += 1;
        errors.push(`${s.full_name} (${s.parent_email}): ${emailRes.error}`);
      }
    } else {
      emailStatus = 'failed';
      emailError = 'Valideyn e-poçt ünvanı qeyd edilməyib.';
      emailFailedCount += 1;
      errors.push(`${s.full_name}: Valideyn e-poçtu əlavə edilməyib.`);
    }

    db.prepare(
      `INSERT INTO notifications
       (id, recipient_user_id, recipient_email, student_id, teacher_id, trigger_type, title, message, channel, email_status, email_error, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'both', ?, ?, 0, ?)`
    ).run(
      crypto.randomUUID(),
      s.parent_id,
      s.parent_email,
      s.id,
      teacherId,
      triggerType,
      title,
      message,
      emailStatus,
      emailError,
      nowIso
    );

    createdCount += 1;
  }

  return {
    createdCount,
    skippedDuplicateCount,
    emailSentCount,
    emailFailedCount,
    notConfiguredCount,
    errors,
  };
}

export async function runScheduledRemindersForAllTeachers(): Promise<void> {
  const teachers = db
    .prepare("SELECT id FROM users WHERE role = 'teacher'")
    .all() as Array<{ id: string }>;

  for (const teacher of teachers) {
    try {
      await runPaymentRemindersForTeacher(teacher.id, { respectSendHour: true });
    } catch (err) {
      console.error(`Scheduled reminder error for teacher ${teacher.id}:`, err);
    }
  }
}

export function startReminderScheduler(): NodeJS.Timeout {
  // Check once shortly after boot, then every 15 minutes
  const bootTimer = setTimeout(() => {
    void runScheduledRemindersForAllTeachers();
  }, 15_000);
  bootTimer.unref();

  const interval = setInterval(() => {
    void runScheduledRemindersForAllTeachers();
  }, 15 * 60 * 1000);
  interval.unref();
  return interval;
}
