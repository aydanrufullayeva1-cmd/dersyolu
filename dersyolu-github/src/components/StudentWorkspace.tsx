import { useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  ClipboardList,
  Download,
  ExternalLink,
  FolderOpen,
  LayoutDashboard,
  Link2,
  Search,
} from 'lucide-react';
import { api, buildAuthenticatedFileUrl } from '../lib/api.ts';
import { formatShortDate, getMaterialTypeLabel } from '../lib/formatters.ts';
import type { DashboardPayload, HomeworkStatus, MaterialType } from '../types/domain.ts';
import { AppShell, type NavItem } from './AppShell.tsx';
import { Modal } from './Modal.tsx';
import { ProgressChart } from './ProgressChart.tsx';
import { AttendanceTag, HomeworkStatusTag } from './StatusBadge.tsx';

interface StudentWorkspaceProps {
  data: DashboardPayload;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
}

type StudentTab = 'overview' | 'homework' | 'lessons' | 'materials' | 'notifications';

export function StudentWorkspace({ data, onRefresh, onLogout }: StudentWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<StudentTab>('overview');
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [materialSearch, setMaterialSearch] = useState('');
  const [materialTypeFilter, setMaterialTypeFilter] = useState<'all' | MaterialType>('all');

  const profile = data.students[0] || null;
  const unreadCount = data.notifications.filter((n) => !n.isRead).length;
  const pendingHwCount = data.homework.filter((h) => h.status !== 'completed').length;

  const filteredMaterials = useMemo(() => {
    const q = materialSearch.trim().toLowerCase();
    return data.materials.filter((m) => {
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
  }, [data.materials, materialSearch, materialTypeFilter]);

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Xülasə', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
    {
      id: 'homework',
      label: 'Tapşırıqlar',
      icon: <ClipboardList className="w-4 h-4 shrink-0" />,
      badgeCount: pendingHwCount,
    },
    { id: 'lessons', label: 'Dərs tarixçəsi', icon: <Calendar className="w-4 h-4 shrink-0" /> },
    { id: 'materials', label: 'Materiallar', icon: <FolderOpen className="w-4 h-4 shrink-0" /> },
    {
      id: 'notifications',
      label: 'Bildirişlər',
      icon: <Bell className="w-4 h-4 shrink-0" />,
      badgeCount: unreadCount,
    },
  ];

  async function handleLinkProfile(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.linkStudentByCode(inviteCode.trim().toUpperCase());
      setInviteCode('');
      setLinkModalOpen(false);
      setBanner({
        type: 'success',
        text: `${res.student.fullName} şagird profili hesabınıza qoşuldu.`,
      });
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Qoşulma zamanı xəta baş verdi.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleHomeworkStatusChange(id: string, status: HomeworkStatus) {
    try {
      await api.updateHomework(id, { status });
      await onRefresh();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Tapşırıq statusu yenilənə bilmədi.',
      });
    }
  }

  return (
    <AppShell
      user={data.user}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={(id) => setActiveTab(id as StudentTab)}
      onLogout={onLogout}
      primaryAction={
        !profile ? (
          <button
            type="button"
            onClick={() => setLinkModalOpen(true)}
            className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 rounded-lg inline-flex items-center gap-1.5"
          >
            <Link2 className="w-4 h-4" />
            <span>Profillə qoşul</span>
          </button>
        ) : undefined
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

      {!profile ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-lg mx-auto">
          <Link2 className="w-10 h-10 text-blue-700 mx-auto mb-3" />
          <h2 className="text-base font-bold text-slate-900">Şagird profiliniz hələ qoşulmayıb</h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            Dərs cədvəli, materiallar və tapşırıqlarınızı görmək üçün müəllimdən aldığınız dəvət kodunu daxil edin.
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
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Fənn, qrup və müəllim</div>
                  <div className="text-lg font-bold text-slate-900 mt-1">{profile.subject}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {profile.grade} · {profile.groupName}
                  </div>
                  {profile.teacherName ? (
                    <div className="text-xs font-medium text-blue-800 mt-1.5">
                      Müəllim: {profile.teacherName}
                    </div>
                  ) : null}
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Həftəlik dərs cədvəli</div>
                  <div className="text-sm font-bold text-slate-900 mt-1.5">
                    {profile.scheduleSummary}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Aktiv tapşırıqlar</div>
                  <div className="text-2xl font-bold text-blue-700 font-mono-num mt-1">
                    {pendingHwCount}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('homework')}
                    className="text-xs font-semibold text-blue-700 hover:underline mt-1"
                  >
                    Tapşırıqlara keç
                  </button>
                </div>
              </section>

              <ProgressChart
                student={profile}
                lessons={data.lessons}
                homework={data.homework}
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">Ev tapşırıqlarım</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('homework')}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Hamısı
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {data.homework.slice(0, 4).map((h) => (
                      <div key={h.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">{h.title}</div>
                          <div className="text-xs text-slate-500 font-mono-num mt-0.5">
                            Son tarix: {formatShortDate(h.dueDate)}
                          </div>
                        </div>
                        <HomeworkStatusTag status={h.status} />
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
                      Hamısı
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200">
                    {data.materials.slice(0, 4).map((m) => (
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

          {activeTab === 'homework' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-900">Ev tapşırıqları və icra statusu</h2>
              </div>
              {data.homework.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">Tapşırıq əlavə edilməyib.</div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {data.homework.map((h) => (
                    <div key={h.id} className="p-5 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">{h.title}</h3>
                          <div className="text-xs text-slate-500 font-mono-num mt-0.5">
                            Son təhvil tarixi: {formatShortDate(h.dueDate)}
                          </div>
                        </div>
                        <HomeworkStatusTag status={h.status} />
                      </div>
                      {h.description ? (
                        <p className="text-xs text-slate-600 leading-relaxed">{h.description}</p>
                      ) : null}
                      {h.teacherFeedback ? (
                        <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                          Müəllim rəyi: {h.teacherFeedback}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-slate-500">Statusu yenilə:</span>
                        {(['pending', 'in_progress', 'completed'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleHomeworkStatusChange(h.id, st)}
                            className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md border ${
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
              )}
            </div>
          )}

          {activeTab === 'lessons' && (
            <div className="space-y-6">
              <ProgressChart
                student={profile}
                lessons={data.lessons}
                homework={data.homework}
              />
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-sm font-bold text-slate-900">Keçirilmiş və növbəti dərslər</h2>
                </div>
                <div className="divide-y divide-slate-200">
                  {data.lessons.map((l) => (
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
            </div>
          )}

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

              {filteredMaterials.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
                  <BookOpen className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                  <p className="text-sm text-slate-600">Material tapılmadı.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredMaterials.map((m) => (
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
                        <p className="text-xs text-slate-700 mt-1">{n.message}</p>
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
                          Oxundu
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

      <Modal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        title="Şagird profilinə qoşul"
        subtitle="Müəllimdən aldığınız 1 dəfəlik və müddətli dəvət kodunu daxil edin."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleLinkProfile} className="space-y-4">
          <div>
            <label htmlFor="student-invite-code" className="block text-xs font-semibold text-slate-700 mb-1">
              Dəvət kodu
            </label>
            <input
              id="student-invite-code"
              type="text"
              required
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder="Məs: DY-MURAD1"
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
              {busy ? 'Yoxlanılır...' : 'Qoşul'}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
