import { useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  Mail,
  Pencil,
  Plus,
  Search,
  Send,
  Settings,
  Share2,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { api, buildAuthenticatedFileUrl } from '../lib/api.ts';
import {
  formatAzDate,
  formatCurrencyAzn,
  formatDateTimeShort,
  formatFileSize,
  formatShortDate,
  getEmailDeliveryLabel,
  getInviteStatusLabel,
  getInviteTargetLabel,
  getMaterialTypeLabel,
  todayIso,
} from '../lib/formatters.ts';
import type {
  AttendanceStatus,
  DashboardPayload,
  HomeworkStatus,
  InviteCodeRecord,
  InviteTargetRole,
  MaterialTargetType,
  MaterialType,
  PaymentStatus,
  StudentRecord,
} from '../types/domain.ts';
import { AppShell, type NavItem } from './AppShell.tsx';
import { ConfirmDialog, Modal } from './Modal.tsx';
import { ProgressChart } from './ProgressChart.tsx';
import { AttendanceTag, HomeworkStatusTag, PaymentStatusTag } from './StatusBadge.tsx';

interface TeacherWorkspaceProps {
  data: DashboardPayload;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
}

type TeacherTab = 'overview' | 'students' | 'lessons' | 'payments' | 'materials' | 'notifications';

export function TeacherWorkspace({ data, onRefresh, onLogout }: TeacherWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<TeacherTab>('overview');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [materialTypeFilter, setMaterialTypeFilter] = useState<'all' | MaterialType>('all');
  const [lessonStudentFilter, setLessonStudentFilter] = useState('all');

  // Modals & selected records
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [viewingStudent, setViewingStudent] = useState<StudentRecord | null>(null);
  const [deletingStudent, setDeletingStudent] = useState<StudentRecord | null>(null);
  const [markingPaidStudent, setMarkingPaidStudent] = useState<StudentRecord | null>(null);

  const [lessonModalOpen, setLessonModalOpen] = useState(false);
  const [homeworkModalOpen, setHomeworkModalOpen] = useState(false);
  const [materialModalOpen, setMaterialModalOpen] = useState(false);
  const [deletingMaterialId, setDeletingMaterialId] = useState<string | null>(null);
  const [manualReminderStudent, setManualReminderStudent] = useState<StudentRecord | null>(null);

  // Invite code creation modal state
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteStudentId, setInviteStudentId] = useState(data.students[0]?.id || '');
  const [inviteTargetRole, setInviteTargetRole] = useState<InviteTargetRole>('student');
  const [inviteTtlHours, setInviteTtlHours] = useState<number>(72);
  const [inviteSendEmail, setInviteSendEmail] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<InviteCodeRecord | null>(null);

  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Student form state
  const [sFullName, setSFullName] = useState('');
  const [sGrade, setSGrade] = useState('10-cu sinif');
  const [sSubject, setSSubject] = useState('Riyaziyyat');
  const [sGroup, setSGroup] = useState('Fərdi');
  const [sParentName, setSParentName] = useState('');
  const [sParentEmail, setSParentEmail] = useState('');
  const [sStudentEmail, setSStudentEmail] = useState('');
  const [sStartDate, setSStartDate] = useState(todayIso());
  const [sSchedule, setSSchedule] = useState('');
  const [sFee, setSFee] = useState('150');
  const [sCycleDays, setSCycleDays] = useState('30');
  const [sNextPay, setSNextPay] = useState(todayIso());
  const [sProgress, setSProgress] = useState('75');
  const [sNotes, setSNotes] = useState('');

  // Lesson form state
  const [lStudentId, setLStudentId] = useState(data.students[0]?.id || '');
  const [lDate, setLDate] = useState(todayIso());
  const [lTime, setLTime] = useState('16:00');
  const [lTopic, setLTopic] = useState('');
  const [lAttendance, setLAttendance] = useState<AttendanceStatus>('present');
  const [lNotes, setLNotes] = useState('');
  const [lDelta, setLDelta] = useState('3');

  // Homework form state
  const [hStudentId, setHStudentId] = useState(data.students[0]?.id || '');
  const [hTitle, setHTitle] = useState('');
  const [hDesc, setHDesc] = useState('');
  const [hDueDate, setHDueDate] = useState(todayIso());

  // Material form state
  const [mTitle, setMTitle] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [mSubject, setMSubject] = useState('Riyaziyyat');
  const [mTopic, setMTopic] = useState('');
  const [mType, setMType] = useState<MaterialType>('pdf');
  const [mTarget, setMTarget] = useState<MaterialTargetType>('all');
  const [mStudentId, setMStudentId] = useState(data.students[0]?.id || '');
  const [mGroupName, setMGroupName] = useState('');
  const [mSourceMode, setMSourceMode] = useState<'upload' | 'link'>('upload');
  const [mExternalUrl, setMExternalUrl] = useState('');
  const [mSelectedFile, setMSelectedFile] = useState<File | null>(null);
  const [mUploadError, setMUploadError] = useState('');

  // Manual reminder state
  const [mrTitle, setMrTitle] = useState('Ödəniş xatırlatması');
  const [mrMessage, setMrMessage] = useState('');
  const [mrSendEmail, setMrSendEmail] = useState(true);

  // Notification settings state
  const settings = data.notificationSettings;
  const [cfgDaysBefore, setCfgDaysBefore] = useState(String(settings?.daysBefore ?? 3));
  const [cfgSendHour, setCfgSendHour] = useState(settings?.sendHour ?? '09:00');
  const [cfgDueDay, setCfgDueDay] = useState(settings?.sendOnDueDay ?? true);
  const [cfgOverdue, setCfgOverdue] = useState(settings?.sendWhenOverdue ?? true);
  const [cfgTplBefore, setCfgTplBefore] = useState(settings?.templateBefore ?? '');
  const [cfgTplDueDay, setCfgTplDueDay] = useState(settings?.templateDueDay ?? '');
  const [cfgTplOverdue, setCfgTplOverdue] = useState(settings?.templateOverdue ?? '');

  const subjects = useMemo(
    () => [...new Set(data.students.map((s) => s.subject).filter(Boolean))],
    [data.students]
  );
  const groups = useMemo(
    () => [...new Set(data.students.map((s) => s.groupName).filter(Boolean))],
    [data.students]
  );

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.students.filter((s) => {
      if (subjectFilter !== 'all' && s.subject !== subjectFilter) return false;
      if (groupFilter !== 'all' && s.groupName !== groupFilter) return false;
      if (paymentFilter !== 'all' && s.paymentStatus !== paymentFilter) return false;
      if (
        q &&
        !s.fullName.toLowerCase().includes(q) &&
        !s.subject.toLowerCase().includes(q) &&
        !s.parentName.toLowerCase().includes(q) &&
        !s.groupName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data.students, searchQuery, subjectFilter, groupFilter, paymentFilter]);

  const filteredMaterials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.materials.filter((m) => {
      if (subjectFilter !== 'all' && m.subject !== subjectFilter) return false;
      if (materialTypeFilter !== 'all' && m.materialType !== materialTypeFilter) return false;
      if (groupFilter !== 'all' && m.groupName && m.groupName !== groupFilter) return false;
      if (
        q &&
        !m.title.toLowerCase().includes(q) &&
        !m.topic.toLowerCase().includes(q) &&
        !m.subject.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data.materials, searchQuery, subjectFilter, materialTypeFilter, groupFilter]);

  const overdueStudents = useMemo(
    () => data.students.filter((s) => s.paymentStatus === 'overdue'),
    [data.students]
  );
  const upcomingStudents = useMemo(
    () => data.students.filter((s) => s.paymentStatus === 'upcoming'),
    [data.students]
  );
  const plannedLessons = useMemo(
    () =>
      data.lessons
        .filter((l) => l.attendance === 'planned')
        .sort((a, b) => a.lessonDate.localeCompare(b.lessonDate)),
    [data.lessons]
  );

  const activeInviteByStudentId = useMemo(() => {
    const map = new Map<string, InviteCodeRecord>();
    for (const inv of data.inviteCodes || []) {
      if (inv.status === 'active' && !map.has(inv.studentId)) {
        map.set(inv.studentId, inv);
      }
    }
    return map;
  }, [data.inviteCodes]);

  const unreadNotifCount = data.notifications.filter((n) => !n.isRead).length;

  const navItems: NavItem[] = [
    { id: 'overview', label: 'İdarə paneli', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
    {
      id: 'students',
      label: 'Şagirdlər',
      icon: <Users className="w-4 h-4 shrink-0" />,
      badgeCount: data.students.length,
    },
    { id: 'lessons', label: 'Dərslər və tapşırıqlar', icon: <Calendar className="w-4 h-4 shrink-0" /> },
    {
      id: 'payments',
      label: 'Ödənişlər',
      icon: <CreditCard className="w-4 h-4 shrink-0" />,
      badgeCount: overdueStudents.length + upcomingStudents.length,
    },
    { id: 'materials', label: 'Materiallar', icon: <FolderOpen className="w-4 h-4 shrink-0" /> },
    {
      id: 'notifications',
      label: 'Bildirişlər',
      icon: <Bell className="w-4 h-4 shrink-0" />,
      badgeCount: unreadNotifCount,
    },
  ];

  function openCreateStudentModal() {
    setEditingStudent(null);
    setSFullName('');
    setSGrade('10-cu sinif');
    setSSubject('Riyaziyyat');
    setSGroup('Fərdi');
    setSParentName('');
    setSParentEmail('');
    setSStudentEmail('');
    setSStartDate(todayIso());
    setSSchedule('Bazar ertəsi, Çərşənbə · 16:00');
    setSFee('150');
    setSCycleDays('30');
    setSNextPay(todayIso());
    setSProgress('75');
    setSNotes('');
    setStudentModalOpen(true);
  }

  function openEditStudentModal(st: StudentRecord) {
    setEditingStudent(st);
    setSFullName(st.fullName);
    setSGrade(st.grade);
    setSSubject(st.subject);
    setSGroup(st.groupName);
    setSParentName(st.parentName);
    setSParentEmail(st.parentEmail);
    setSStudentEmail(st.studentEmail);
    setSStartDate(st.startDate);
    setSSchedule(st.scheduleSummary);
    setSFee(String(st.monthlyFee));
    setSCycleDays(String(st.billingCycleDays));
    setSNextPay(st.nextPaymentDate);
    setSProgress(String(st.progressScore));
    setSNotes(st.teacherNotes);
    setStudentModalOpen(true);
  }

  async function handleSaveStudent(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const payload = {
        fullName: sFullName.trim(),
        grade: sGrade.trim(),
        subject: sSubject.trim(),
        groupName: sGroup.trim() || 'Fərdi',
        parentName: sParentName.trim(),
        parentEmail: sParentEmail.trim(),
        studentEmail: sStudentEmail.trim(),
        startDate: sStartDate,
        scheduleSummary: sSchedule.trim(),
        monthlyFee: Number(sFee),
        billingCycleDays: Number(sCycleDays) || 30,
        nextPaymentDate: sNextPay,
        teacherNotes: sNotes.trim(),
        progressScore: Number(sProgress) || 70,
      };
      if (editingStudent) {
        await api.updateStudent(editingStudent.id, payload);
        setBanner({ type: 'success', text: `${payload.fullName} profili yeniləndi.` });
      } else {
        const res = await api.createStudent(payload);
        setBanner({
          type: 'success',
          text: `${payload.fullName} siyahıya əlavə edildi. Valideyn/şagird dəvət kodu: ${res.student.inviteCode}`,
        });
      }
      setStudentModalOpen(false);
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Şagird məlumatı saxlanıla bilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteStudent() {
    if (!deletingStudent) return;
    setBusy(true);
    try {
      await api.deleteStudent(deletingStudent.id);
      setBanner({ type: 'success', text: `${deletingStudent.fullName} silindi.` });
      setDeletingStudent(null);
      if (viewingStudent?.id === deletingStudent.id) setViewingStudent(null);
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Şagird silinə bilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmMarkPaid() {
    if (!markingPaidStudent) return;
    setBusy(true);
    try {
      const res = await api.markPaymentPaid(markingPaidStudent.id, {
        paidDate: todayIso(),
        amount: markingPaidStudent.monthlyFee,
      });
      setBanner({
        type: 'success',
        text: `${markingPaidStudent.fullName} üçün ödəniş təsdiqləndi. Növbəti ödəniş tarixi: ${formatShortDate(res.nextPaymentDate)}.`,
      });
      setMarkingPaidStudent(null);
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Ödəniş qeyd edilə bilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateLesson(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const student = data.students.find((s) => s.id === lStudentId);
      await api.createLesson({
        studentId: lStudentId,
        lessonDate: lDate,
        lessonTime: lTime,
        subject: student?.subject || 'Dərs',
        topic: lTopic.trim(),
        attendance: lAttendance,
        notes: lNotes.trim(),
        progressDelta: Number(lDelta) || 0,
      });
      setLessonModalOpen(false);
      setLTopic('');
      setLNotes('');
      setBanner({ type: 'success', text: 'Dərs qeydi bazaya əlavə edildi.' });
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Dərs qeydi əlavə edilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateHomework(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createHomework({
        studentId: hStudentId,
        title: hTitle.trim(),
        description: hDesc.trim(),
        dueDate: hDueDate,
      });
      setHomeworkModalOpen(false);
      setHTitle('');
      setHDesc('');
      setBanner({ type: 'success', text: 'Ev tapşırığı əlavə edildi.' });
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Ev tapşırığı əlavə edilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateHomeworkStatus(id: string, status: HomeworkStatus) {
    try {
      await api.updateHomework(id, { status });
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Tapşırıq statusu yenilənmədi.',
      });
    }
  }

  async function handleSaveMaterial(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMUploadError('');
    try {
      let fileUrl = mExternalUrl.trim();
      let originalFilename = '';
      let fileSize = 0;

      if (mSourceMode === 'upload') {
        if (!mSelectedFile) {
          setMUploadError('Zəhmət olmasa yükləmək üçün fayl seçin.');
          setBusy(false);
          return;
        }
        const uploaded = await api.uploadFile(mSelectedFile);
        fileUrl = uploaded.fileUrl;
        originalFilename = uploaded.originalFilename;
        fileSize = uploaded.fileSize;
      } else if (!fileUrl) {
        setMUploadError('Zəhmət olmasa etibarlı HTTPS keçid ünvanı daxil edin.');
        setBusy(false);
        return;
      }

      await api.createMaterial({
        title: mTitle.trim(),
        description: mDesc.trim(),
        subject: mSubject.trim(),
        topic: mTopic.trim(),
        materialType: mType,
        fileUrl,
        originalFilename,
        fileSize,
        targetType: mTarget,
        studentId: mTarget === 'student' ? mStudentId : null,
        groupName: mTarget === 'group' ? mGroupName : '',
      });

      setMaterialModalOpen(false);
      setMTitle('');
      setMDesc('');
      setMTopic('');
      setMExternalUrl('');
      setMSelectedFile(null);
      setBanner({ type: 'success', text: 'Dərs materialı əlavə edildi və paylaşıldı.' });
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Material yüklənə bilmədi.';
      setMUploadError(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteMaterial() {
    if (!deletingMaterialId) return;
    setBusy(true);
    try {
      await api.deleteMaterial(deletingMaterialId);
      setDeletingMaterialId(null);
      setBanner({ type: 'success', text: 'Material silindi.' });
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Material silinə bilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRunReminders() {
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.runReminders();
      if (res.createdCount === 0) {
        setBanner({
          type: 'success',
          text: 'Hazırda ödənişi yaxınlaşan və ya gecikən şagird üçün yeni xatırlatma tələb olunmur.',
        });
      } else if (res.emailFailedCount > 0 || res.notConfiguredCount > 0) {
        const detail =
          res.errors[0] ||
          'Xarici e-poçt xidməti (SMTP/Resend) konfiqurasiya edilmədiyi üçün yalnız saytdaxili bildirişlər yaradıldı.';
        setBanner({
          type: res.emailFailedCount > 0 ? 'error' : 'success',
          text: `${res.createdCount} bildiriş yaradıldı (Göndərilən e-poçt: ${res.emailSentCount}, E-poçt qoşulmayan/xəta: ${
            res.notConfiguredCount + res.emailFailedCount
          }). ${detail}`,
        });
      } else {
        setBanner({
          type: 'success',
          text: `${res.createdCount} ödəniş xatırlatması həm sayt daxilində, həm də e-poçtla uğurla göndərildi.`,
        });
      }
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Xatırlatmalar işlədilə bilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSendManualReminder(e: FormEvent) {
    e.preventDefault();
    if (!manualReminderStudent) return;
    setBusy(true);
    try {
      const res = await api.sendManualReminder({
        studentId: manualReminderStudent.id,
        title: mrTitle.trim(),
        message: mrMessage.trim(),
        sendEmail: mrSendEmail,
      });
      setManualReminderStudent(null);
      if (res.emailStatus === 'sent') {
        setBanner({ type: 'success', text: 'Bildiriş sayt daxilində və e-poçtla göndərildi.' });
      } else if (res.emailStatus === 'failed') {
        setBanner({
          type: 'error',
          text: `Saytdaxili bildiriş yaradıldı, lakin e-poçt göndərilmədi: ${res.emailError}`,
        });
      } else {
        setBanner({
          type: 'success',
          text: res.emailError || 'Saytdaxili bildiriş valideynə çatdırıldı.',
        });
      }
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Bildiriş göndərilə bilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNotificationSettings(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.updateNotificationSettings({
        daysBefore: Number(cfgDaysBefore) || 3,
        sendHour: cfgSendHour,
        sendOnDueDay: cfgDueDay,
        sendWhenOverdue: cfgOverdue,
        templateBefore: cfgTplBefore.trim(),
        templateDueDay: cfgTplDueDay.trim(),
        templateOverdue: cfgTplOverdue.trim(),
      });
      setBanner({ type: 'success', text: 'Bildiriş vaxtı və mətn şablonları yadda saxlanıldı.' });
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Parametrlər yadda saxlanıla bilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  function handleCopyInvite(code: string) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  }

  function handleCopyShareMessage(studentName: string, invite: InviteCodeRecord) {
    const msg = [
      `DərsYolu dəvət kodu (${studentName}): ${invite.code}`,
      `Kim üçün: ${getInviteTargetLabel(invite.targetRole)}`,
      `Son istifadə tarixi: ${formatDateTimeShort(invite.expiresAt)}`,
      `Qeyd: Bu kod 1 dəfəlikdir. Qeydiyyat zamanı "Şagird dəvət kodu" xanasına daxil edin.`,
    ].join('\n');
    if (navigator.clipboard) {
      navigator.clipboard.writeText(msg).catch(() => {});
    }
    setCopiedCode(`share:${invite.id}`);
    setTimeout(() => setCopiedCode(null), 2000);
  }

  function openCreateInviteModal(student?: StudentRecord) {
    setCreatedInvite(null);
    setInviteStudentId(student?.id || data.students[0]?.id || '');
    setInviteTargetRole('student');
    setInviteTtlHours(72);
    setInviteSendEmail(false);
    setInviteModalOpen(true);
  }

  async function handleCreateInviteCode(e: FormEvent) {
    e.preventDefault();
    if (!inviteStudentId) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.createInviteCode({
        studentId: inviteStudentId,
        targetRole: inviteTargetRole,
        ttlHours: inviteTtlHours,
        sendEmail: inviteSendEmail,
      });
      setCreatedInvite(res.invite);
      const studentObj = data.students.find((s) => s.id === inviteStudentId);
      if (viewingStudent?.id === inviteStudentId) {
        setViewingStudent({ ...viewingStudent, inviteCode: res.invite.code });
      }
      if (inviteSendEmail && res.emailStatus === 'sent') {
        setBanner({
          type: 'success',
          text: `${studentObj?.fullName || 'Şagird'} üçün 1 dəfəlik dəvət kodu (${res.invite.code}) yaradıldı və e-poçtla göndərildi.`,
        });
      } else if (inviteSendEmail && res.emailError) {
        setBanner({
          type: 'success',
          text: `Dəvət kodu yaradıldı (${res.invite.code}), lakin e-poçt göndərilmədi: ${res.emailError}`,
        });
      } else {
        setBanner({
          type: 'success',
          text: `${studentObj?.fullName || 'Şagird'} üçün yeni 1 dəfəlik dəvət kodu yaradıldı: ${res.invite.code}`,
        });
      }
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Dəvət kodu yaradıla bilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeInvite(invite: InviteCodeRecord) {
    setBusy(true);
    setBanner(null);
    try {
      await api.revokeInviteCode(invite.id);
      setBanner({
        type: 'success',
        text: `${invite.code} dəvət kodu ləğv edildi.`,
      });
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Dəvət kodu ləğv edilə bilmədi.',
      });
    } finally {
      setBusy(false);
    }
  }

  const primaryAction = (
    <button
      type="button"
      onClick={
        activeTab === 'materials'
          ? () => setMaterialModalOpen(true)
          : activeTab === 'lessons'
          ? () => {
              setLStudentId(data.students[0]?.id || '');
              setLessonModalOpen(true);
            }
          : openCreateStudentModal
      }
      className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
    >
      <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>
        {activeTab === 'materials'
          ? 'Material əlavə et'
          : activeTab === 'lessons'
          ? 'Dərs qeyd et'
          : 'Yeni şagird'}
      </span>
    </button>
  );

  return (
    <AppShell
      user={data.user}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={(id) => setActiveTab(id as TeacherTab)}
      onLogout={onLogout}
      primaryAction={primaryAction}
    >
      {banner ? (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`mb-6 px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-4 ${
            banner.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Bağla
          </button>
        </div>
      ) : null}

      {/* OVERVIEW TAB */}
      {activeTab === 'overview' && (
        <div className="space-y-8">
          {/* 4 KPI Summary Strip */}
          <section aria-label="Əsas göstəricilər" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Aktiv şagirdlər</div>
              <div className="text-2xl font-bold text-slate-900 font-mono-num mt-1">
                {data.students.length}
              </div>
              <div className="text-xs text-slate-500 mt-1">{subjects.length} fənn üzrə</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Yaxınlaşan ödənişlər</div>
              <div className="text-2xl font-bold text-amber-700 font-mono-num mt-1">
                {upcomingStudents.length}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {formatCurrencyAzn(upcomingStudents.reduce((s, x) => s + x.monthlyFee, 0))} gözlənilir
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Ödənişi gecikənlər</div>
              <div className="text-2xl font-bold text-rose-700 font-mono-num mt-1">
                {overdueStudents.length}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {formatCurrencyAzn(overdueStudents.reduce((s, x) => s + x.monthlyFee, 0))} gecikmə
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Növbəti dərslər</div>
              <div className="text-2xl font-bold text-blue-700 font-mono-num mt-1">
                {plannedLessons.length}
              </div>
              <div className="text-xs text-slate-500 mt-1">Planlaşdırılmış dərs</div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Upcoming & Overdue Payments */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-slate-900">
                  Yaxınlaşan və gecikən ödənişlər
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('payments')}
                  className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
                >
                  Hamısına bax
                </button>
              </div>
              {overdueStudents.length + upcomingStudents.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  Bütün şagirdlərin cari ödənişləri qaydasındadır.
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {[...overdueStudents, ...upcomingStudents].map((st) => (
                    <div
                      key={st.id}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {st.fullName}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          <span>{st.subject}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono-num">{formatShortDate(st.nextPaymentDate)}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono-num font-semibold text-slate-700">
                            {formatCurrencyAzn(st.monthlyFee)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <PaymentStatusTag status={st.paymentStatus} />
                        <button
                          type="button"
                          onClick={() => setMarkingPaidStudent(st)}
                          className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap"
                        >
                          Ödənilib
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setManualReminderStudent(st);
                            setMrTitle(`Ödəniş xatırlatması — ${st.fullName}`);
                            setMrMessage(
                              `Hörmətli ${st.parentName || 'valideyn'}, ${st.fullName} üçün ${formatShortDate(
                                st.nextPaymentDate
                              )} tarixli ${st.monthlyFee} AZN ödəniş haqqında xatırlatma.`
                            );
                          }}
                          aria-label={`${st.fullName} üçün xatırlatma göndər`}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-600 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 rounded-lg"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Next Planned Lessons */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-slate-900">Növbəti dərslər</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('lessons')}
                  className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
                >
                  Cədvəli aç
                </button>
              </div>
              {plannedLessons.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  Planlaşdırılmış növbəti dərs yoxdur.
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {plannedLessons.slice(0, 5).map((l) => (
                    <div key={l.id} className="px-5 py-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {l.studentName}
                        </span>
                        <span className="text-xs font-mono-num font-medium text-blue-700 shrink-0">
                          {formatShortDate(l.lessonDate)} · {l.lessonTime}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1 truncate">
                        {l.subject} · {l.topic}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Recently Added Materials */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">Son əlavə edilmiş materiallar</h2>
              <button
                type="button"
                onClick={() => setActiveTab('materials')}
                className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
              >
                Bütün materiallar
              </button>
            </div>
            {data.materials.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Hələ material əlavə edilməyib.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                {data.materials.slice(0, 4).map((m) => (
                  <div key={m.id} className="p-5 flex items-start justify-between gap-4 border-b border-slate-200">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">{m.title}</div>
                      <div className="text-xs text-slate-500 mt-1">
                        <span>{m.subject}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{m.topic}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{getMaterialTypeLabel(m.materialType)}</span>
                      </div>
                    </div>
                    <a
                      href={buildAuthenticatedFileUrl(m.fileUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                    >
                      <span>Aç</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* STUDENTS TAB */}
      {activeTab === 'students' && (
        <div className="space-y-5">
          {/* Search & Filters Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Şagird axtar"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Şagird, valideyn və ya fənn üzrə axtar..."
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>
              <div className="md:col-span-3">
                <select
                  aria-label="Fənn filtri"
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                >
                  <option value="all">Bütün fənlər</option>
                  {subjects.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-4">
                <select
                  aria-label="Qrup filtri"
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                >
                  <option value="all">Bütün qruplar</option>
                  {groups.map((grp) => (
                    <option key={grp} value={grp}>
                      {grp}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                {(
                  [
                    { id: 'all', label: 'Hamısı' },
                    { id: 'paid', label: 'Ödənilib' },
                    { id: 'upcoming', label: 'Yaxınlaşır' },
                    { id: 'overdue', label: 'Gecikib' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentFilter(opt.id)}
                    className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      paymentFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {data.students.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openCreateInviteModal()}
                  className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dəvət kodu yarat</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Students List */}
          {filteredStudents.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <Users className="w-10 h-10 text-slate-400 mx-auto mb-3" />
              <h3 className="text-sm font-bold text-slate-900">Şagird tapılmadı</h3>
              <p className="text-xs text-slate-500 mt-1">
                Axtarış şərtlərinə uyğun şagird yoxdur və ya hələ şagird əlavə edilməyib.
              </p>
              <button
                type="button"
                onClick={openCreateStudentModal}
                className="mt-4 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
              >
                İlk şagirdi əlavə et
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Şagird</th>
                      <th className="py-3 px-4">Fənn və Qrup</th>
                      <th className="py-3 px-4">Cədvəl</th>
                      <th className="py-3 px-4 text-right">Aylıq ödəniş</th>
                      <th className="py-3 px-4">Növbəti ödəniş</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">İrəliləyiş</th>
                      <th className="py-3 px-4 text-right">Əməliyyatlar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredStudents.map((st) => {
                      const activeInvite = activeInviteByStudentId.get(st.id);
                      return (
                        <tr key={st.id} className="hover:bg-slate-50/80">
                          <td className="py-3.5 px-4">
                            <button
                              type="button"
                              onClick={() => setViewingStudent(st)}
                              className="font-semibold text-slate-900 hover:text-blue-700 text-left"
                            >
                              {st.fullName}
                            </button>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {st.grade} · Valideyn: {st.parentName || 'Qeyd edilməyib'}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Şagird hesabı: {st.userId ? 'Bağlanıb' : 'Bağlanmayıb'} · Valideyn:{' '}
                              {st.parentId ? 'Bağlanıb' : 'Bağlanmayıb'}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              {activeInvite ? (
                                <>
                                  <span className="text-[11px] text-slate-500">Aktiv kod:</span>
                                  <code className="text-[11px] font-mono-num font-semibold text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                                    {activeInvite.code}
                                  </code>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyInvite(activeInvite.code)}
                                    aria-label={`${st.fullName} dəvət kodunu kopyala`}
                                    className="text-[11px] font-medium text-slate-600 hover:text-blue-700 inline-flex items-center gap-0.5"
                                    title="Kodu kopyala"
                                  >
                                    {copiedCode === activeInvite.code ? (
                                      <Check className="w-3 h-3 text-emerald-700" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyShareMessage(st.fullName, activeInvite)}
                                    className="text-[11px] font-medium text-blue-700 hover:underline inline-flex items-center gap-0.5"
                                  >
                                    <Share2 className="w-3 h-3" />
                                    <span>
                                      {copiedCode === `share:${activeInvite.id}` ? 'Paylaşım mətni kopyalandı' : 'Göstər / Paylaş'}
                                    </span>
                                  </button>
                                </>
                              ) : (
                                <>
                                  <span className="text-[11px] text-slate-400">Aktiv dəvət kodu yoxdur</span>
                                  <button
                                    type="button"
                                    onClick={() => openCreateInviteModal(st)}
                                    className="text-[11px] font-semibold text-blue-700 hover:underline"
                                  >
                                    Kod yarat
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-slate-900">{st.subject}</div>
                            <div className="text-xs text-slate-500">{st.groupName}</div>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600 max-w-[180px]">
                            {st.scheduleSummary}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-slate-900">
                            {formatCurrencyAzn(st.monthlyFee)}
                          </td>
                          <td className="py-3.5 px-4 font-mono-num text-xs text-slate-700">
                            {formatShortDate(st.nextPaymentDate)}
                          </td>
                          <td className="py-3.5 px-4">
                            <PaymentStatusTag status={st.paymentStatus} />
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-blue-700">
                            {st.progressScore}%
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openCreateInviteModal(st)}
                                aria-label={`${st.fullName} üçün dəvət kodu yarat`}
                                title="1 dəfəlik dəvət kodu yarat"
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-blue-700 hover:bg-blue-50 rounded-md"
                              >
                                <KeyRound className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setViewingStudent(st)}
                                aria-label={`${st.fullName} profilinə bax`}
                                className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-md whitespace-nowrap"
                              >
                                Profil
                              </button>
                              <button
                                type="button"
                                onClick={() => setMarkingPaidStudent(st)}
                                aria-label={`${st.fullName} ödənişini ödənilib qeyd et`}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-emerald-700 hover:bg-emerald-50 rounded-md"
                                title="Ödənilib kimi qeyd et"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditStudentModal(st)}
                                aria-label={`${st.fullName} məlumatlarını redaktə et`}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-md"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingStudent(st)}
                                aria-label={`${st.fullName} şagirdini sil`}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-rose-700 hover:bg-rose-50 rounded-md"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Invite Codes History & Management */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Şagird və valideyn dəvət kodları</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Hər dəvət kodu yalnız 1 dəfə istifadə olunur və müəyyən edilmiş müddət bitdikdə avtomatik etibarsız olur.
                </p>
              </div>
              {data.students.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openCreateInviteModal()}
                  className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Yeni dəvət kodu</span>
                </button>
              ) : null}
            </div>
            {(data.inviteCodes || []).length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Hələ dəvət kodu yaradılmayıb.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Şagird</th>
                      <th className="py-3 px-4">Dəvət kodu</th>
                      <th className="py-3 px-4">Kim üçün</th>
                      <th className="py-3 px-4">Son istifadə tarixi</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Əməliyyat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {(data.inviteCodes || []).map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {inv.studentName || 'Şagird'}
                        </td>
                        <td className="py-3 px-4">
                          <code className="font-mono-num font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            {inv.code}
                          </code>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {getInviteTargetLabel(inv.targetRole)}
                        </td>
                        <td className="py-3 px-4 font-mono-num text-slate-600">
                          {formatDateTimeShort(inv.expiresAt)}
                        </td>
                        <td className="py-3 px-4">
                          {inv.status === 'active' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>{getInviteStatusLabel(inv.status)}</span>
                            </span>
                          ) : inv.status === 'used' ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-semibold">
                                <Check className="w-3 h-3" />
                                <span>{getInviteStatusLabel(inv.status)}</span>
                              </span>
                              {inv.usedByName ? (
                                <div className="text-[11px] text-slate-500">
                                  {inv.usedByName} · {formatDateTimeShort(inv.usedAt)}
                                </div>
                              ) : null}
                            </div>
                          ) : inv.status === 'expired' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                              <Clock className="w-3 h-3" />
                              <span>{getInviteStatusLabel(inv.status)}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
                              <Ban className="w-3 h-3" />
                              <span>{getInviteStatusLabel(inv.status)}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {inv.status === 'active' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopyInvite(inv.code)}
                                className="min-h-[32px] px-2.5 py-1 font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded inline-flex items-center gap-1"
                              >
                                {copiedCode === inv.code ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-700" />
                                    <span>Kopyalandı</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Kodu kopyala</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopyShareMessage(inv.studentName || 'Şagird', inv)
                                }
                                className="min-h-[32px] px-2.5 py-1 font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded inline-flex items-center gap-1"
                              >
                                <Share2 className="w-3 h-3" />
                                <span>
                                  {copiedCode === `share:${inv.id}` ? 'Kopyalandı' : 'Mesaj kopyala'}
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRevokeInvite(inv)}
                                className="min-h-[32px] px-2.5 py-1 font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded inline-flex items-center gap-1 disabled:opacity-60"
                              >
                                <Ban className="w-3 h-3" />
                                <span>Ləğv et</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* LESSONS & HOMEWORK TAB */}
      {activeTab === 'lessons' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <label htmlFor="lesson-student-filter" className="text-xs font-semibold text-slate-700">
                Şagird seçimi:
              </label>
              <select
                id="lesson-student-filter"
                value={lessonStudentFilter}
                onChange={(e) => setLessonStudentFilter(e.target.value)}
                className="min-h-[40px] px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="all">Bütün şagirdlər</option>
                {data.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setLStudentId(
                    lessonStudentFilter !== 'all' ? lessonStudentFilter : data.students[0]?.id || ''
                  );
                  setLessonModalOpen(true);
                }}
                className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Dərs qeyd et</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setHStudentId(
                    lessonStudentFilter !== 'all' ? lessonStudentFilter : data.students[0]?.id || ''
                  );
                  setHomeworkModalOpen(true);
                }}
                className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ClipboardList className="w-4 h-4" />
                <span>Tapşırıq əlavə et</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Lessons History */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-900">Keçirilmiş və planlaşdırılan dərslər</h2>
              </div>
              <div className="divide-y divide-slate-200">
                {data.lessons
                  .filter((l) => lessonStudentFilter === 'all' || l.studentId === lessonStudentFilter)
                  .map((l) => (
                    <div key={l.id} className="p-5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-sm font-bold text-slate-900">{l.studentName}</span>
                          <span className="text-xs text-slate-500"> · {l.subject}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono-num text-slate-600">
                            {formatShortDate(l.lessonDate)} · {l.lessonTime}
                          </span>
                          <AttendanceTag status={l.attendance} />
                        </div>
                      </div>
                      <div className="text-sm font-medium text-slate-800">{l.topic}</div>
                      {l.notes ? <p className="text-xs text-slate-600">{l.notes}</p> : null}
                      {l.attendance === 'planned' ? (
                        <div className="pt-1 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await api.updateLesson(l.id, { attendance: 'present' });
                              await onRefresh();
                            }}
                            className="min-h-[32px] px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100"
                          >
                            İştirak etdi kimi qeyd et
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.updateLesson(l.id, { attendance: 'absent' });
                              await onRefresh();
                            }}
                            className="min-h-[32px] px-2.5 py-1 text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-md hover:bg-rose-100"
                          >
                            Qayıb
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
              </div>
            </section>

            {/* Homework List */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-900">Ev tapşırıqları</h2>
              </div>
              <div className="divide-y divide-slate-200">
                {data.homework
                  .filter((h) => lessonStudentFilter === 'all' || h.studentId === lessonStudentFilter)
                  .map((h) => (
                    <div key={h.id} className="p-5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{h.title}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {h.studentName} · Son tarix:{' '}
                            <span className="font-mono-num">{formatShortDate(h.dueDate)}</span>
                          </div>
                        </div>
                        <HomeworkStatusTag status={h.status} />
                      </div>
                      {h.description ? <p className="text-xs text-slate-600">{h.description}</p> : null}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {(['pending', 'in_progress', 'completed'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleUpdateHomeworkStatus(h.id, st)}
                            className={`min-h-[32px] px-2.5 py-1 text-[11px] font-semibold rounded-md border ${
                              h.status === st
                                ? 'bg-blue-50 text-blue-800 border-blue-200'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {st === 'pending'
                              ? 'Gözləyir'
                              : st === 'in_progress'
                              ? 'İcra olunur'
                              : 'Tamamlanıb'}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* PAYMENTS & REMINDERS TAB */}
      {activeTab === 'payments' && (
        <div className="space-y-6">
          {/* Action bar & Service status */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Ödəniş xatırlatmalarını idarə et</h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Ödəniş tarixinə yaxınlaşan, bu gün ödəniş günü olan və ya müddəti keçən şagirdlərin valideynlərinə saytdaxili və e-poçt bildirişləri göndərin.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRunReminders}
                  className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-2 disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  <span>{busy ? 'Yoxlanılır...' : 'Xatırlatmaları indi yoxla və göndər'}</span>
                </button>
              </div>
            </div>

            {data.serviceStatus ? (
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Settings className="w-4 h-4 text-slate-600" />
                  <span>Xidmət inteqrasiyalarının vəziyyəti</span>
                </div>
                <div className="text-xs space-y-2">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900 flex items-center justify-between">
                      <span>E-poçt xidməti ({data.serviceStatus.email.provider.toUpperCase()})</span>
                      <span
                        className={
                          data.serviceStatus.email.configured ? 'text-emerald-700' : 'text-amber-700'
                        }
                      >
                        {data.serviceStatus.email.configured ? 'Qoşulub' : 'Test rejimi'}
                      </span>
                    </div>
                    <p className="text-slate-600 mt-1">{data.serviceStatus.email.detail}</p>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="font-semibold text-slate-900 flex items-center justify-between">
                      <span>Fayl saxlancı ({data.serviceStatus.storage.provider.toUpperCase()})</span>
                      <span className="text-emerald-700">Aktivdir</span>
                    </div>
                    <p className="text-slate-600 mt-1">{data.serviceStatus.storage.detail}</p>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* Student Billing Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">Şagirdlər üzrə ödəniş dövrləri</h2>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'all', label: 'Hamısı' },
                    { id: 'overdue', label: 'Gecikib' },
                    { id: 'upcoming', label: 'Yaxınlaşır' },
                    { id: 'paid', label: 'Ödənilib' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentFilter(opt.id)}
                    className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md ${
                      paymentFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Şagird və valideyn</th>
                    <th className="py-3 px-4 text-right">Məbləğ</th>
                    <th className="py-3 px-4 text-right">Dövr</th>
                    <th className="py-3 px-4">Son ödəniş tarixi</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Əməliyyatlar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {data.students
                    .filter((s) => paymentFilter === 'all' || s.paymentStatus === paymentFilter)
                    .map((st) => (
                      <tr key={st.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{st.fullName}</div>
                          <div className="text-xs text-slate-500">
                            {st.parentName || 'Valideyn'} · {st.parentEmail || 'E-poçt yoxdur'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-slate-900">
                          {formatCurrencyAzn(st.monthlyFee)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num text-xs text-slate-600">
                          {st.billingCycleDays} gün
                        </td>
                        <td className="py-3.5 px-4 font-mono-num text-xs text-slate-700">
                          {formatAzDate(st.nextPaymentDate)}
                        </td>
                        <td className="py-3.5 px-4">
                          <PaymentStatusTag status={st.paymentStatus} />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setMarkingPaidStudent(st)}
                              className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg whitespace-nowrap"
                            >
                              Ödənilib kimi qeyd et
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setManualReminderStudent(st);
                                setMrTitle(`Ödəniş xatırlatması — ${st.fullName}`);
                                setMrMessage(
                                  `Hörmətli ${st.parentName || 'valideyn'}, ${st.fullName} üçün ${formatShortDate(
                                    st.nextPaymentDate
                                  )} tarixli ${st.monthlyFee} AZN ödəniş haqqında xatırlatma.`
                                );
                              }}
                              className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                            >
                              Xatırlatma göndər
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Payment History */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-sm font-bold text-slate-900">Ödəniş tarixçəsi</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Şagird</th>
                    <th className="py-3 px-4 text-right">Məbləğ</th>
                    <th className="py-3 px-4">Son tarix</th>
                    <th className="py-3 px-4">Ödəniş tarixi</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Qeyd</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {data.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4 font-medium text-slate-900">{p.studentName}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold">
                        {formatCurrencyAzn(p.amount)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                        {formatShortDate(p.dueDate)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                        {formatShortDate(p.paidDate)}
                      </td>
                      <td className="py-3 px-4">
                        <PaymentStatusTag status={p.status} />
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{p.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Notification Timing & Template Settings */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
            <h2 className="text-sm font-bold text-slate-900 mb-1">
              Bildiriş vaxtı və mətn şablonları
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Şablonlarda <code className="font-mono-num bg-slate-100 px-1 rounded">{'{valideyn}'}</code>,{' '}
              <code className="font-mono-num bg-slate-100 px-1 rounded">{'{sagird}'}</code>,{' '}
              <code className="font-mono-num bg-slate-100 px-1 rounded">{'{mebleg}'}</code> və{' '}
              <code className="font-mono-num bg-slate-100 px-1 rounded">{'{tarix}'}</code> dəyişənlərindən istifadə edə bilərsiniz.
            </p>
            <form onSubmit={handleSaveNotificationSettings} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label htmlFor="cfg-days" className="block text-xs font-semibold text-slate-700 mb-1">
                    Neçə gün əvvəl xatırlat
                  </label>
                  <input
                    id="cfg-days"
                    type="number"
                    min={1}
                    max={30}
                    value={cfgDaysBefore}
                    onChange={(e) => setCfgDaysBefore(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-hour" className="block text-xs font-semibold text-slate-700 mb-1">
                    Göndərilmə saatı
                  </label>
                  <input
                    id="cfg-hour"
                    type="time"
                    value={cfgSendHour}
                    onChange={(e) => setCfgSendHour(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <label className="flex items-center gap-2.5 pt-5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfgDueDay}
                    onChange={(e) => setCfgDueDay(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-700"
                  />
                  <span>Ödəniş günü xatırlat</span>
                </label>
                <label className="flex items-center gap-2.5 pt-5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfgOverdue}
                    onChange={(e) => setCfgOverdue(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-700"
                  />
                  <span>Gecikdikdə xatırlat</span>
                </label>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="tpl-before" className="block text-xs font-semibold text-slate-700 mb-1">
                    Ödənişdən əvvəl şablonu
                  </label>
                  <textarea
                    id="tpl-before"
                    rows={3}
                    value={cfgTplBefore}
                    onChange={(e) => setCfgTplBefore(e.target.value)}
                    className="w-full p-3 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="tpl-dueday" className="block text-xs font-semibold text-slate-700 mb-1">
                    Həmin gün şablonu
                  </label>
                  <textarea
                    id="tpl-dueday"
                    rows={3}
                    value={cfgTplDueDay}
                    onChange={(e) => setCfgTplDueDay(e.target.value)}
                    className="w-full p-3 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="tpl-overdue" className="block text-xs font-semibold text-slate-700 mb-1">
                    Gecikmə şablonu
                  </label>
                  <textarea
                    id="tpl-overdue"
                    rows={3}
                    value={cfgTplOverdue}
                    onChange={(e) => setCfgTplOverdue(e.target.value)}
                    className="w-full p-3 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                >
                  Parametrləri yadda saxla
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* MATERIALS TAB */}
      {activeTab === 'materials' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Material axtar"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Material adı və ya mövzu axtar..."
                className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-3">
              <select
                aria-label="Fənn filtri"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="all">Bütün fənlər</option>
                {subjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-4">
              <select
                aria-label="Material növü"
                value={materialTypeFilter}
                onChange={(e) => setMaterialTypeFilter(e.target.value as 'all' | MaterialType)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="all">Bütün növlər</option>
                <option value="pdf">PDF sənəd</option>
                <option value="presentation">Təqdimat</option>
                <option value="video">Video dərs</option>
                <option value="image">Şəkil</option>
                <option value="link">Veb keçid</option>
              </select>
            </div>
          </div>

          {filteredMaterials.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <BookOpen className="w-10 h-10 text-slate-400 mx-auto mb-3" />
              <h3 className="text-sm font-bold text-slate-900">Material tapılmadı</h3>
              <p className="text-xs text-slate-500 mt-1">
                PDF, şəkil, təqdimat və ya video keçidi əlavə edərək şagirdlərlə paylaşın.
              </p>
              <button
                type="button"
                onClick={() => setMaterialModalOpen(true)}
                className="mt-4 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg"
              >
                Material əlavə et
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredMaterials.map((m) => (
                <article
                  key={m.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="text-xs text-slate-500 mb-1.5">
                      <span>{m.subject}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{m.topic}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{getMaterialTypeLabel(m.materialType)}</span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900">{m.title}</h3>
                    {m.description ? (
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{m.description}</p>
                    ) : null}
                  </div>

                  <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-500">
                      <span>
                        {m.targetType === 'all'
                          ? 'Bütün şagirdlər'
                          : m.targetType === 'group'
                          ? `Qrup: ${m.groupName}`
                          : `Şagird: ${m.studentName}`}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-num">{formatShortDate(m.createdAt)}</span>
                      {m.fileSize > 0 ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono-num">{formatFileSize(m.fileSize)}</span>
                        </>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={buildAuthenticatedFileUrl(m.fileUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg inline-flex items-center gap-1.5"
                      >
                        {m.fileUrl.startsWith('/api/uploads/') ? (
                          <Download className="w-3.5 h-3.5" />
                        ) : (
                          <ExternalLink className="w-3.5 h-3.5" />
                        )}
                        <span>Aç / Yüklə</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setDeletingMaterialId(m.id)}
                        aria-label={`${m.title} materialını sil`}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-rose-700 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* NOTIFICATIONS TAB */}
      {activeTab === 'notifications' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900">Göndərilmiş bildirişlər jurnalı</h2>
            <button
              type="button"
              onClick={handleRunReminders}
              disabled={busy}
              className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg"
            >
              Xatırlatmaları yoxla
            </button>
          </div>
          {data.notifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Hələ bildiriş yaradılmayıb.</div>
          ) : (
            <div className="divide-y divide-slate-200">
              {data.notifications.map((n) => (
                <div key={n.id} className="p-5 flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                      <span className="font-mono-num">{formatShortDate(n.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{n.recipientEmail || 'Saytdaxili'}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          n.emailStatus === 'sent'
                            ? 'text-emerald-700 font-semibold'
                            : n.emailStatus === 'failed'
                            ? 'text-rose-700 font-semibold'
                            : 'text-amber-700 font-semibold'
                        }
                      >
                        {getEmailDeliveryLabel(n.emailStatus)}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">{n.title}</h3>
                    <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                    {n.emailError ? (
                      <p className="text-xs text-rose-700 mt-1.5 flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                        <span>{n.emailError}</span>
                      </p>
                    ) : null}
                  </div>
                  {!n.isRead ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.markNotificationRead(n.id);
                        await onRefresh();
                      }}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0"
                    >
                      Oxundu
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* STUDENT CREATE / EDIT MODAL */}
      <Modal
        open={studentModalOpen}
        onClose={() => setStudentModalOpen(false)}
        title={editingStudent ? `${editingStudent.fullName} — Redaktə et` : 'Yeni şagird əlavə et'}
        subtitle="Valideyn və şagird e-poçtu daxil edilərsə, hesablar avtomatik əlaqələndiriləcək."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveStudent} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ad və soyad *</label>
              <input
                type="text"
                required
                value={sFullName}
                onChange={(e) => setSFullName(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sinif *</label>
              <input
                type="text"
                required
                value={sGrade}
                onChange={(e) => setSGrade(e.target.value)}
                placeholder="Məs: 11-ci sinif"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Fənn *</label>
              <input
                type="text"
                required
                value={sSubject}
                onChange={(e) => setSSubject(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Qrup və ya Fərdi</label>
              <input
                type="text"
                value={sGroup}
                onChange={(e) => setSGroup(e.target.value)}
                placeholder="Fərdi / Abituriyent Qrupu A"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Valideynin adı</label>
              <input
                type="text"
                value={sParentName}
                onChange={(e) => setSParentName(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Valideyn e-poçtu</label>
              <input
                type="email"
                value={sParentEmail}
                onChange={(e) => setSParentEmail(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Şagird e-poçtu</label>
              <input
                type="email"
                value={sStudentEmail}
                onChange={(e) => setSStudentEmail(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Başlama tarixi</label>
              <input
                type="date"
                value={sStartDate}
                onChange={(e) => setSStartDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Dərs cədvəli *</label>
            <input
              type="text"
              required
              value={sSchedule}
              onChange={(e) => setSSchedule(e.target.value)}
              placeholder="Bazar ertəsi, Çərşənbə · 16:00"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Aylıq ödəniş (AZN) *</label>
              <input
                type="number"
                required
                min={1}
                value={sFee}
                onChange={(e) => setSFee(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ödəniş dövrü (gün)</label>
              <input
                type="number"
                min={7}
                max={365}
                value={sCycleDays}
                onChange={(e) => setSCycleDays(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Növbəti ödəniş *</label>
              <input
                type="date"
                required
                value={sNextPay}
                onChange={(e) => setSNextPay(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">İrəliləyiş (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={sProgress}
                onChange={(e) => setSProgress(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Müəllim qeydləri</label>
            <textarea
              rows={3}
              value={sNotes}
              onChange={(e) => setSNotes(e.target.value)}
              className="w-full p-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setStudentModalOpen(false)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Ləğv et
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
            >
              {busy ? 'Yadda saxlanır...' : editingStudent ? 'Yadda saxla' : 'Əlavə et'}
            </button>
          </div>
        </form>
      </Modal>

      {/* STUDENT DETAIL PROFILE MODAL */}
      <Modal
        open={Boolean(viewingStudent)}
        onClose={() => setViewingStudent(null)}
        title={viewingStudent ? viewingStudent.fullName : ''}
        subtitle={
          viewingStudent
            ? `${viewingStudent.grade} · ${viewingStudent.subject} · ${viewingStudent.groupName}`
            : ''
        }
        maxWidthClass="max-w-3xl"
      >
        {viewingStudent ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs">
              <div>
                <div className="text-slate-500">Valideyn</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {viewingStudent.parentName || '—'}
                </div>
                <div className="text-slate-600">{viewingStudent.parentEmail || 'E-poçt yoxdur'}</div>
              </div>
              <div>
                <div className="text-slate-500">Dərs cədvəli və başlama</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {viewingStudent.scheduleSummary}
                </div>
                <div className="text-slate-600 font-mono-num">
                  Başlama: {formatShortDate(viewingStudent.startDate)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">1 dəfəlik dəvət kodu</div>
                {(() => {
                  const activeInv = activeInviteByStudentId.get(viewingStudent.id);
                  return activeInv ? (
                    <div className="mt-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="font-mono-num font-bold text-sm text-blue-800 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                          {activeInv.code}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyInvite(activeInv.code)}
                          className="min-h-[30px] px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded inline-flex items-center gap-1"
                        >
                          {copiedCode === activeInv.code ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" />
                              <span>Kopyalandı</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Kopyala</span>
                            </>
                          )}
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {getInviteTargetLabel(activeInv.targetRole)} · Son tarix:{' '}
                        <span className="font-mono-num">{formatDateTimeShort(activeInv.expiresAt)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openCreateInviteModal(viewingStudent)}
                        className="text-[11px] font-semibold text-blue-700 hover:underline inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>Yeni 1 dəfəlik kod yarat</span>
                      </button>
                    </div>
                  ) : (
                    <div className="mt-1 space-y-1.5">
                      <div className="text-slate-600">Aktiv kod yoxdur (istifadə olunub və ya vaxtı bitib).</div>
                      <button
                        type="button"
                        onClick={() => openCreateInviteModal(viewingStudent)}
                        className="min-h-[32px] px-2.5 py-1 text-xs font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Dəvət kodu yarat</span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>

            <ProgressChart
              student={viewingStudent}
              lessons={data.lessons}
              homework={data.homework}
            />

            {viewingStudent.teacherNotes ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="text-xs font-bold text-slate-900 mb-1">Müəllimin qeydləri</div>
                <p className="text-sm text-slate-700 leading-relaxed">{viewingStudent.teacherNotes}</p>
              </div>
            ) : null}

            <div>
              <h3 className="text-xs font-bold text-slate-900 mb-2">Ödəniş tarixçəsi</h3>
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3">Son tarix</th>
                      <th className="py-2.5 px-3">Ödəniş tarixi</th>
                      <th className="py-2.5 px-3 text-right">Məbləğ</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {data.payments
                      .filter((p) => p.studentId === viewingStudent.id)
                      .map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 px-3 font-mono-num">{formatShortDate(p.dueDate)}</td>
                          <td className="py-2.5 px-3 font-mono-num">{formatShortDate(p.paidDate)}</td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-semibold">
                            {formatCurrencyAzn(p.amount)}
                          </td>
                          <td className="py-2.5 px-3">
                            <PaymentStatusTag status={p.status} />
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* LESSON CREATE MODAL */}
      <Modal
        open={lessonModalOpen}
        onClose={() => setLessonModalOpen(false)}
        title="Keçirilmiş və ya planlaşdırılan dərs qeyd et"
      >
        <form onSubmit={handleCreateLesson} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Şagird *</label>
            <select
              required
              value={lStudentId}
              onChange={(e) => setLStudentId(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {data.students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.subject})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tarix *</label>
              <input
                type="date"
                required
                value={lDate}
                onChange={(e) => setLDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Saat *</label>
              <input
                type="time"
                required
                value={lTime}
                onChange={(e) => setLTime(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Dərsin mövzusu *</label>
            <input
              type="text"
              required
              value={lTopic}
              onChange={(e) => setLTopic(e.target.value)}
              placeholder="Məs: Kvadrat bərabərsizliklərin intervallar üsulu ilə həlli"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Davamiyyət</label>
              <select
                value={lAttendance}
                onChange={(e) => setLAttendance(e.target.value as AttendanceStatus)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="present">İştirak edib</option>
                <option value="late">Gecikib</option>
                <option value="absent">Qayıb</option>
                <option value="planned">Planlaşdırılıb</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                İrəliləyiş dəyişimi (%)
              </label>
              <input
                type="number"
                min={-10}
                max={20}
                value={lDelta}
                onChange={(e) => setLDelta(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Qeydlər</label>
            <textarea
              rows={3}
              value={lNotes}
              onChange={(e) => setLNotes(e.target.value)}
              className="w-full p-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setLessonModalOpen(false)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Ləğv et
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg"
            >
              Dərsi yadda saxla
            </button>
          </div>
        </form>
      </Modal>

      {/* HOMEWORK CREATE MODAL */}
      <Modal
        open={homeworkModalOpen}
        onClose={() => setHomeworkModalOpen(false)}
        title="Yeni ev tapşırığı əlavə et"
      >
        <form onSubmit={handleCreateHomework} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Şagird *</label>
            <select
              required
              value={hStudentId}
              onChange={(e) => setHStudentId(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {data.students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.subject})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tapşırığın adı *</label>
            <input
              type="text"
              required
              value={hTitle}
              onChange={(e) => setHTitle(e.target.value)}
              placeholder="Məs: Məsələlər toplusu səh. 48"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Son təhvil tarixi *</label>
            <input
              type="date"
              required
              value={hDueDate}
              onChange={(e) => setHDueDate(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Təsvir</label>
            <textarea
              rows={3}
              value={hDesc}
              onChange={(e) => setHDesc(e.target.value)}
              className="w-full p-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setHomeworkModalOpen(false)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Ləğv et
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg"
            >
              Əlavə et
            </button>
          </div>
        </form>
      </Modal>

      {/* MATERIAL CREATE MODAL */}
      <Modal
        open={materialModalOpen}
        onClose={() => setMaterialModalOpen(false)}
        title="Yeni dərs materialı əlavə et"
        subtitle="PDF, şəkil, təqdimat faylı yükləyin və ya video/veb keçidi əlavə edin."
      >
        <form onSubmit={handleSaveMaterial} className="space-y-4">
          {mUploadError ? (
            <div role="alert" className="p-3 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg">
              {mUploadError}
            </div>
          ) : null}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Materialın adı *</label>
            <input
              type="text"
              required
              value={mTitle}
              onChange={(e) => setMTitle(e.target.value)}
              placeholder="Məs: Kvadrat tənliklər üzrə iş vərəqi"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Fənn *</label>
              <input
                type="text"
                required
                value={mSubject}
                onChange={(e) => setMSubject(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mövzu *</label>
              <input
                type="text"
                required
                value={mTopic}
                onChange={(e) => setMTopic(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Material növü</label>
              <select
                value={mType}
                onChange={(e) => setMType(e.target.value as MaterialType)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="pdf">PDF sənəd</option>
                <option value="presentation">Təqdimat</option>
                <option value="image">Şəkil</option>
                <option value="video">Video dərs</option>
                <option value="link">Veb keçid</option>
                <option value="other">Digər</option>
              </select>
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">Mənbə seçimi</span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-3">
              <button
                type="button"
                onClick={() => setMSourceMode('upload')}
                className={`min-h-[38px] text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 ${
                  mSourceMode === 'upload' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Cihazdan fayl yüklə</span>
              </button>
              <button
                type="button"
                onClick={() => setMSourceMode('link')}
                className={`min-h-[38px] text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 ${
                  mSourceMode === 'link' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Video / Veb keçidi</span>
              </button>
            </div>

            {mSourceMode === 'upload' ? (
              <label className="block border border-dashed border-slate-300 rounded-xl p-4 text-center cursor-pointer hover:bg-slate-50">
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.ppt,.pptx,.doc,.docx,.mp4"
                  onChange={(e) => setMSelectedFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
                <div className="text-xs font-semibold text-blue-700">
                  {mSelectedFile
                    ? `Seçildi: ${mSelectedFile.name} (${formatFileSize(mSelectedFile.size)})`
                    : 'Fayl seçmək üçün klikləyin (PDF, JPG, PNG, PPTX, DOCX, MP4)'}
                </div>
              </label>
            ) : (
              <input
                type="url"
                value={mExternalUrl}
                onChange={(e) => setMExternalUrl(e.target.value)}
                placeholder="https://..."
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kimlərə aid edilsin</label>
              <select
                value={mTarget}
                onChange={(e) => setMTarget(e.target.value as MaterialTargetType)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="all">Bütün şagirdlər</option>
                <option value="group">Xüsusi qrup</option>
                <option value="student">Tək şagird</option>
              </select>
            </div>

            {mTarget === 'student' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Şagird seçin</label>
                <select
                  value={mStudentId}
                  onChange={(e) => setMStudentId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {data.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {mTarget === 'group' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Qrup adı</label>
                <input
                  type="text"
                  required
                  value={mGroupName}
                  onChange={(e) => setMGroupName(e.target.value)}
                  placeholder="Məs: Abituriyent Qrupu A"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            ) : null}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Qısa təsvir</label>
            <textarea
              rows={2}
              value={mDesc}
              onChange={(e) => setMDesc(e.target.value)}
              className="w-full p-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setMaterialModalOpen(false)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Ləğv et
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg"
            >
              {busy ? 'Yüklənir...' : 'Materialı paylaş'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MANUAL REMINDER MODAL */}
      <Modal
        open={Boolean(manualReminderStudent)}
        onClose={() => setManualReminderStudent(null)}
        title="Valideynə xatırlatma göndər"
        subtitle={
          manualReminderStudent
            ? `${manualReminderStudent.fullName} · ${manualReminderStudent.parentEmail || 'E-poçt qeyd edilməyib'}`
            : ''
        }
      >
        <form onSubmit={handleSendManualReminder} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Başlıq</label>
            <input
              type="text"
              required
              value={mrTitle}
              onChange={(e) => setMrTitle(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mesaj mətni</label>
            <textarea
              rows={4}
              required
              value={mrMessage}
              onChange={(e) => setMrMessage(e.target.value)}
              className="w-full p-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={mrSendEmail}
              onChange={(e) => setMrSendEmail(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-700"
            />
            <span>Həmçinin valideynə e-poçt göndər</span>
          </label>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setManualReminderStudent(null)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Ləğv et
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg"
            >
              {busy ? 'Göndərilir...' : 'Göndər'}
            </button>
          </div>
        </form>
      </Modal>

      {/* INVITE CODE CREATE & SHARE MODAL */}
      <Modal
        open={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        title="Şagird / Valideyn dəvət kodu yarat"
        subtitle="Yaradılan kod yalnız 1 dəfə istifadə olunur və seçilən müddət bitdikdə etibarsız olur."
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-5">
          {createdInvite ? (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-900">
                  1 dəfəlik dəvət kodu hazırdır
                </span>
                <span className="text-[11px] font-mono-num text-emerald-800">
                  Son tarix: {formatDateTimeShort(createdInvite.expiresAt)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-emerald-200 rounded-lg px-4 py-3">
                <code className="text-xl font-bold font-mono-num tracking-wider text-slate-900">
                  {createdInvite.code}
                </code>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyInvite(createdInvite.code)}
                    className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5"
                  >
                    {copiedCode === createdInvite.code ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Kodu kopyala</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const st = data.students.find((s) => s.id === createdInvite.studentId);
                      handleCopyShareMessage(st?.fullName || 'Şagird', createdInvite);
                    }}
                    className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>
                      {copiedCode === `share:${createdInvite.id}` ? 'Mesaj kopyalandı' : 'Mesajı kopyala'}
                    </span>
                  </button>
                </div>
              </div>
              <p className="text-xs text-emerald-800 leading-relaxed">
                Bu kodu valideynə və ya şagirdə göstərin. Qeydiyyat zamanı kod daxil edildikdə hesab avtomatik olaraq sizə və{' '}
                <strong>{data.students.find((s) => s.id === createdInvite.studentId)?.fullName}</strong> profilinə bağlanacaq.
              </p>
            </div>
          ) : null}

          <form onSubmit={handleCreateInviteCode} className="space-y-4">
            <div>
              <label htmlFor="inv-student" className="block text-xs font-semibold text-slate-700 mb-1">
                Şagird seçin *
              </label>
              <select
                id="inv-student"
                required
                value={inviteStudentId}
                onChange={(e) => setInviteStudentId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {data.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.subject} · {s.grade})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="inv-role" className="block text-xs font-semibold text-slate-700 mb-1">
                  Kim istifadə edəcək
                </label>
                <select
                  id="inv-role"
                  value={inviteTargetRole}
                  onChange={(e) => setInviteTargetRole(e.target.value as InviteTargetRole)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="student">Yalnız şagird</option>
                  <option value="parent">Yalnız valideyn</option>
                  <option value="any">Valideyn və ya şagird</option>
                </select>
              </div>
              <div>
                <label htmlFor="inv-ttl" className="block text-xs font-semibold text-slate-700 mb-1">
                  Etibarlılıq müddəti
                </label>
                <select
                  id="inv-ttl"
                  value={inviteTtlHours}
                  onChange={(e) => setInviteTtlHours(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value={24}>24 saat (1 gün)</option>
                  <option value={72}>72 saat (3 gün)</option>
                  <option value={168}>7 gün</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs sm:text-sm text-slate-700">
              <input
                type="checkbox"
                checked={inviteSendEmail}
                onChange={(e) => setInviteSendEmail(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700"
              />
              <span>Qeyd olunmuş e-poçt ünvanına da göndər</span>
            </label>

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Bağla
              </button>
              <button
                type="submit"
                disabled={busy || !inviteStudentId}
                className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
              >
                {busy ? 'Yaradılır...' : createdInvite ? 'Yenidən kod yarat' : 'Dəvət kodu yarat'}
              </button>
            </div>
          </form>
        </div>
      </Modal>

      {/* CONFIRMATION DIALOGS */}
      <ConfirmDialog
        open={Boolean(markingPaidStudent)}
        onClose={() => setMarkingPaidStudent(null)}
        onConfirm={handleConfirmMarkPaid}
        busy={busy}
        title="Ödənişi təsdiqlə"
        message={
          markingPaidStudent
            ? `${markingPaidStudent.fullName} üçün ${formatCurrencyAzn(
                markingPaidStudent.monthlyFee
              )} məbləğində ödənişi "ödənilib" kimi qeyd etmək istədiyinizə əminsiniz? Növbəti ödəniş dövrü avtomatik yenilənəcək.`
            : ''
        }
        confirmLabel="Ödənilib kimi qeyd et"
      />

      <ConfirmDialog
        open={Boolean(deletingStudent)}
        onClose={() => setDeletingStudent(null)}
        onConfirm={handleDeleteStudent}
        busy={busy}
        danger
        title="Şagird profilini sil"
        message={
          deletingStudent
            ? `${deletingStudent.fullName} və onun bütün dərs/ödəniş qeydləri silinəcək. Bu əməliyyat geri qaytarıla bilməz.`
            : ''
        }
        confirmLabel="Bəli, sil"
      />

      <ConfirmDialog
        open={Boolean(deletingMaterialId)}
        onClose={() => setDeletingMaterialId(null)}
        onConfirm={handleDeleteMaterial}
        busy={busy}
        danger
        title="Materialı sil"
        message="Bu dərs materialını siyahıdan silmək istədiyinizə əminsiniz?"
        confirmLabel="Bəli, sil"
      />
    </AppShell>
  );
}
