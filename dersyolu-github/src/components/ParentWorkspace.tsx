import { useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  CreditCard,
  Download,
  ExternalLink,
  FolderOpen,
  LayoutDashboard,
  Link2,
  Search,
} from 'lucide-react';
import { api, buildAuthenticatedFileUrl } from '../lib/api.ts';
import {
  formatAzDate,
  formatCurrencyAzn,
  formatShortDate,
  getMaterialTypeLabel,
} from '../lib/formatters.ts';
import type { DashboardPayload, MaterialType } from '../types/domain.ts';
import { AppShell, type NavItem } from './AppShell.tsx';
import { Modal } from './Modal.tsx';
import { ProgressChart } from './ProgressChart.tsx';
import { AttendanceTag, HomeworkStatusTag, PaymentStatusTag } from './StatusBadge.tsx';

interface ParentWorkspaceProps {
  data: DashboardPayload;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
}

type ParentTab = 'overview' | 'payments' | 'lessons' | 'materials' | 'notifications';

export function ParentWorkspace({ data, onRefresh, onLogout }: ParentWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<ParentTab>('overview');
  const [selectedChildId, setSelectedChildId] = useState<string>(data.students[0]?.id || '');
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [materialSearch, setMaterialSearch] = useState('');
  const [materialTypeFilter, setMaterialTypeFilter] = useState<'all' | MaterialType>('all');

  const activeChild =
    data.students.find((s) => s.id === selectedChildId) || data.students[0] || null;

  const childPayments = useMemo(
    () =>
      activeChild ? data.payments.filter((p) => p.studentId === activeChild.id) : data.payments,
    [data.payments, activeChild]
  );

  const childLessons = useMemo(
    () =>
      activeChild ? data.lessons.filter((l) => l.studentId === activeChild.id) : data.lessons,
    [data.lessons, activeChild]
  );

  const childHomework = useMemo(
    () =>
      activeChild ? data.homework.filter((h) => h.studentId === activeChild.id) : data.homework,
    [data.homework, activeChild]
  );

  const childMaterials = useMemo(() => {
    const q = materialSearch.trim().toLowerCase();
    return data.materials.filter((m) => {
      if (activeChild) {
        if (m.targetType === 'student' && m.studentId !== activeChild.id) return false;
        if (m.targetType === 'group' && m.groupName !== activeChild.groupName) return false;
      }
      if (materialTypeFilter !== 'all' && m.materialType !== materialTypeFilter) return false;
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
  }, [data.materials, activeChild, materialSearch, materialTypeFilter]);

  const unreadCount = data.notifications.filter((n) => !n.isRead).length;

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Xülasə', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
    { id: 'payments', label: 'Ödənişlər', icon: <CreditCard className="w-4 h-4 shrink-0" /> },
    { id: 'lessons', label: 'Dərs tarixçəsi', icon: <Calendar className="w-4 h-4 shrink-0" /> },
    { id: 'materials', label: 'Materiallar', icon: <FolderOpen className="w-4 h-4 shrink-0" /> },
    {
      id: 'notifications',
      label: 'Bildirişlər',
      icon: <Bell className="w-4 h-4 shrink-0" />,
      badgeCount: unreadCount,
    },
  ];

  async function handleLinkChild(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.linkStudentByCode(inviteCode.trim().toUpperCase());
      setInviteCode('');
      setLinkModalOpen(false);
      setSelectedChildId(res.student.id);
      setBanner({
        type: 'success',
        text: `${res.student.fullName} profili hesabınızla əlaqələndirildi.`,
      });
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Dəvət kodu ilə əlaqələndirmə baş tutmadı.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      user={data.user}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={(id) => setActiveTab(id as ParentTab)}
      onLogout={onLogout}
      primaryAction={
        <button
          type="button"
          onClick={() => setLinkModalOpen(true)}
          className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Link2 className="w-4 h-4 shrink-0" />
          <span>Övlad əlavə et</span>
        </button>
      }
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

      {/* Child selector when parent has multiple children */}
      {data.students.length > 1 ? (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Övlad seçimi:</span>
          <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg">
            {data.students.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setSelectedChildId(st.id)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md ${
                  activeChild?.id === st.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st.fullName}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {!activeChild ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-lg mx-auto">
          <Link2 className="w-10 h-10 text-blue-700 mx-auto mb-3" />
          <h2 className="text-base font-bold text-slate-900">Hələ əlaqələndirilmiş şagird yoxdur</h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            Müəllimdən aldığınız 6 simvollu dəvət kodunu (məsələn, <code className="font-mono-num">DY-KENAN3</code>) daxil edərək övladınızın dərs və ödəniş məlumatlarını görə bilərsiniz.
          </p>
          <button
            type="button"
            onClick={() => setLinkModalOpen(true)}
            className="mt-5 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
          >
            Dəvət kodu ilə qoşul
          </button>
        </div>
      ) : (
        <>
          {/* OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Summary row */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Şagird, sinif və müəllim</div>
                  <div className="text-lg font-bold text-slate-900 mt-1">{activeChild.fullName}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {activeChild.grade} · {activeChild.subject}
                  </div>
                  {activeChild.teacherName ? (
                    <div className="text-xs font-medium text-blue-800 mt-1.5">
                      Müəllim: {activeChild.teacherName}
                    </div>
                  ) : null}
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Dərs cədvəli</div>
                  <div className="text-sm font-bold text-slate-900 mt-1.5">
                    {activeChild.scheduleSummary}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">{activeChild.groupName}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Ödəniş statusu</div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <PaymentStatusTag status={activeChild.paymentStatus} />
                    <span className="font-mono-num font-bold text-slate-900">
                      {formatCurrencyAzn(activeChild.monthlyFee)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-2 font-mono-num">
                    Son tarix: {formatShortDate(activeChild.nextPaymentDate)}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Oxunmamış bildirişlər</div>
                  <div className="text-2xl font-bold text-blue-700 font-mono-num mt-1">
                    {unreadCount}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('notifications')}
                    className="text-xs font-semibold text-blue-700 hover:underline mt-1"
                  >
                    Bildirişlərə bax
                  </button>
                </div>
              </section>

              <ProgressChart
                student={activeChild}
                lessons={childLessons}
                homework={childHomework}
              />

              {activeChild.teacherNotes ? (
                <section className="bg-white border border-slate-200 rounded-xl p-5">
                  <h2 className="text-sm font-bold text-slate-900 mb-1.5">Müəllimin qeydi</h2>
                  <p className="text-sm text-slate-700 leading-relaxed">{activeChild.teacherNotes}</p>
                </section>
              ) : null}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">Son dərslər</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('lessons')}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Hamısına bax
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {childLessons.slice(0, 4).map((l) => (
                      <div key={l.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {l.topic}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 font-mono-num">
                            {formatShortDate(l.lessonDate)} · {l.lessonTime}
                          </div>
                        </div>
                        <AttendanceTag status={l.attendance} />
                      </div>
                    ))}
                  </div>
                </section>

                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">Son materiallar</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('materials')}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Hamısına bax
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {childMaterials.slice(0, 4).map((m) => (
                      <div key={m.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">{m.title}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {m.subject} · {getMaterialTypeLabel(m.materialType)}
                          </div>
                        </div>
                        <a
                          href={buildAuthenticatedFileUrl(m.fileUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[34px] px-3 py-1 text-xs font-semibold text-blue-700 bg-blue-50 rounded-lg inline-flex items-center gap-1 shrink-0"
                        >
                          <span>Aç</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* PAYMENTS */}
          {activeTab === 'payments' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-500">Növbəti ödəniş tarixi</div>
                  <div className="text-xl font-bold text-slate-900 font-mono-num mt-1">
                    {formatAzDate(activeChild.nextPaymentDate)}
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    Aylıq məbləğ: <strong className="font-mono-num">{formatCurrencyAzn(activeChild.monthlyFee)}</strong>
                  </div>
                </div>
                <PaymentStatusTag status={activeChild.paymentStatus} />
              </div>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-bold text-slate-900">Əvvəlki və cari ödənişlər</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Son ödəniş tarixi</th>
                        <th className="py-3 px-4">Ödənildiyi tarix</th>
                        <th className="py-3 px-4 text-right">Məbləğ</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Qeyd</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {childPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-3.5 px-4 font-mono-num text-xs">
                            {formatShortDate(p.dueDate)}
                          </td>
                          <td className="py-3.5 px-4 font-mono-num text-xs text-slate-600">
                            {formatShortDate(p.paidDate)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num font-semibold">
                            {formatCurrencyAzn(p.amount)}
                          </td>
                          <td className="py-3.5 px-4">
                            <PaymentStatusTag status={p.status} />
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600">{p.note || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* LESSONS & HOMEWORK */}
          {activeTab === 'lessons' && (
            <div className="space-y-6">
              <ProgressChart
                student={activeChild}
                lessons={childLessons}
                homework={childHomework}
              />
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h2 className="text-sm font-bold text-slate-900">Dərs tarixçəsi</h2>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {childLessons.map((l) => (
                      <div key={l.id} className="p-5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono-num text-slate-500">
                            {formatShortDate(l.lessonDate)} · {l.lessonTime}
                          </span>
                          <AttendanceTag status={l.attendance} />
                        </div>
                        <div className="text-sm font-bold text-slate-900">{l.topic}</div>
                        {l.notes ? <p className="text-xs text-slate-600">{l.notes}</p> : null}
                      </div>
                    ))}
                  </div>
                </section>

                <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200">
                    <h2 className="text-sm font-bold text-slate-900">Ev tapşırıqları</h2>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {childHomework.map((h) => (
                      <div key={h.id} className="p-5 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-sm font-semibold text-slate-900">{h.title}</div>
                          <HomeworkStatusTag status={h.status} />
                        </div>
                        <div className="text-xs text-slate-500 font-mono-num">
                          Son tarix: {formatShortDate(h.dueDate)}
                        </div>
                        {h.description ? <p className="text-xs text-slate-600">{h.description}</p> : null}
                        {h.teacherFeedback ? (
                          <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2 mt-1">
                            Müəllim rəyi: {h.teacherFeedback}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* MATERIALS */}
          {activeTab === 'materials' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={materialSearch}
                    onChange={(e) => setMaterialSearch(e.target.value)}
                    placeholder="Material adı və ya mövzu axtar..."
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-4">
                  <select
                    value={materialTypeFilter}
                    onChange={(e) => setMaterialTypeFilter(e.target.value as 'all' | MaterialType)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="all">Bütün növlər</option>
                    <option value="pdf">PDF sənəd</option>
                    <option value="presentation">Təqdimat</option>
                    <option value="video">Video dərs</option>
                    <option value="image">Şəkil</option>
                  </select>
                </div>
              </div>

              {childMaterials.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
                  <BookOpen className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                  <p className="text-sm text-slate-600">Paylaşılan dərs materialı tapılmadı.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {childMaterials.map((m) => (
                    <article
                      key={m.id}
                      className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="text-xs text-slate-500 mb-1">
                          {m.subject} · {m.topic} · {getMaterialTypeLabel(m.materialType)}
                        </div>
                        <h3 className="text-base font-bold text-slate-900">{m.title}</h3>
                        {m.description ? (
                          <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                            {m.description}
                          </p>
                        ) : null}
                      </div>
                      <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
                        <span className="text-xs font-mono-num text-slate-500">
                          {formatShortDate(m.createdAt)}
                        </span>
                        <a
                          href={buildAuthenticatedFileUrl(m.fileUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg inline-flex items-center gap-1.5"
                        >
                          {m.fileUrl.startsWith('/api/uploads/') ? (
                            <Download className="w-3.5 h-3.5" />
                          ) : (
                            <ExternalLink className="w-3.5 h-3.5" />
                          )}
                          <span>Aç / Yüklə</span>
                        </a>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-900">Bildirişlər</h2>
              </div>
              {data.notifications.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">Bildiriş yoxdur.</div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {data.notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-5 flex items-start justify-between gap-4 ${
                        !n.isRead ? 'bg-blue-50/40' : ''
                      }`}
                    >
                      <div>
                        <div className="text-xs font-mono-num text-slate-500 mb-1">
                          {formatShortDate(n.createdAt)}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900">{n.title}</h3>
                        <p className="text-xs text-slate-700 mt-1 leading-relaxed">{n.message}</p>
                      </div>
                      {!n.isRead ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.markNotificationRead(n.id);
                            await onRefresh();
                          }}
                          className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-lg shrink-0"
                        >
                          Oxundu kimi qeyd et
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 shrink-0">Oxunub</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Link Child Modal */}
      <Modal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        title="Övlad profilini əlaqələndir"
        subtitle="Müəllimin verdiyi 1 dəfəlik və müddətli dəvət kodunu daxil edin."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleLinkChild} className="space-y-4">
          <div>
            <label htmlFor="parent-invite-code" className="block text-xs font-semibold text-slate-700 mb-1">
              Dəvət kodu
            </label>
            <input
              id="parent-invite-code"
              type="text"
              required
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder="Məs: DY-KENAN3"
              className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setLinkModalOpen(false)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Ləğv et
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg"
            >
              {busy ? 'Yoxlanılır...' : 'Əlaqələndir'}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
