import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import type { AuthSession, UserRole } from '../types/domain.ts';
import { Modal } from './Modal.tsx';

type AuthTab = 'login' | 'register' | 'reset';

interface AuthViewProps {
  onAuthenticated: (session: AuthSession) => void;
}

const WORKSPACE_IMAGE = '/src/assets/images/auth_tutoring_workspace_1795349313164.jpg';

function GoogleIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      />
    </svg>
  );
}

function getInitialAuthTab(): AuthTab {
  if (typeof window === 'undefined') return 'login';
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const tabParam = params.get('tab')?.toLowerCase();
  if (path.endsWith('/register') || tabParam === 'register') return 'register';
  if (path.endsWith('/reset') || tabParam === 'reset') return 'reset';
  return 'login';
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [tab, setTab] = useState<AuthTab>(getInitialAuthTab);
  const [imageFailed, setImageFailed] = useState(false);

  // Google OAuth state
  const [googleClientId, setGoogleClientId] = useState<string>('');
  const [showGoogleGuide, setShowGoogleGuide] = useState(false);
  const [googlePromptActive, setGooglePromptActive] = useState(false);
  const googleBtnLoginRef = useRef<HTMLDivElement>(null);
  const googleBtnRegRef = useRef<HTMLDivElement>(null);

  // Pending Google registration state (when user logs in via Google but has no role yet)
  const [pendingGoogleData, setPendingGoogleData] = useState<{
    credential?: string;
    isMock?: boolean;
    googleUser: {
      googleId: string;
      email: string;
      fullName: string;
      avatarUrl: string | null;
    };
  } | null>(null);
  const [pendingRole, setPendingRole] = useState<UserRole>('parent');
  const [pendingInviteCode, setPendingInviteCode] = useState('');
  const [pendingPhone, setPendingPhone] = useState('');

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Register state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regRole, setRegRole] = useState<UserRole>('parent');
  const [regInviteCode, setRegInviteCode] = useState('');

  // Reset state
  const [resetEmail, setResetEmail] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'verify'>('request');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [previewCode, setPreviewCode] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Fetch Google Client ID on mount
  useEffect(() => {
    let mounted = true;
    api
      .getAuthConfig()
      .then((cfg) => {
        if (mounted && cfg.googleClientId) {
          setGoogleClientId(cfg.googleClientId);
        }
      })
      .catch((err) => {
        console.warn('Google auth sazlamaları alına bilmədi:', err);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Initialize and render Google Identity Services buttons if clientId is available
  useEffect(() => {
    if (!googleClientId) return;

    function renderGsi() {
      if (!window.google?.accounts?.id) return false;

      try {
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (response: { credential: string }) => {
            handleGoogleCredential(response.credential);
          },
        });

        if (googleBtnLoginRef.current) {
          googleBtnLoginRef.current.innerHTML = '';
          window.google.accounts.id.renderButton(googleBtnLoginRef.current, {
            theme: 'outline',
            size: 'large',
            text: 'signin_with',
            shape: 'rectangular',
            width: 320,
            locale: 'az',
          });
        }

        if (googleBtnRegRef.current) {
          googleBtnRegRef.current.innerHTML = '';
          window.google.accounts.id.renderButton(googleBtnRegRef.current, {
            theme: 'outline',
            size: 'large',
            text: 'signup_with',
            shape: 'rectangular',
            width: 320,
            locale: 'az',
          });
        }
        return true;
      } catch (err) {
        console.warn('GSI render error:', err);
        return false;
      }
    }

    if (!renderGsi()) {
      const timer = setInterval(() => {
        if (renderGsi()) {
          clearInterval(timer);
        }
      }, 500);
      return () => clearInterval(timer);
    }
  }, [googleClientId, tab, regRole, regInviteCode, regPhone]);

  function switchTab(next: AuthTab) {
    setTab(next);
    setError('');
    setNotice('');
  }

  // Handle Google Credential from GSI
  async function handleGoogleCredential(
    credential: string,
    override?: { role?: UserRole; inviteCode?: string; phone?: string }
  ) {
    setError('');
    setNotice('');
    setBusy(true);

    const targetRole = override?.role || (tab === 'register' ? regRole : undefined);
    const targetInvite =
      override?.inviteCode !== undefined ? override.inviteCode : (tab === 'register' ? regInviteCode.trim() : undefined);
    const targetPhone =
      override?.phone !== undefined ? override.phone : (tab === 'register' ? regPhone.trim() : undefined);

    try {
      const res = await api.googleAuth({
        credential,
        role: targetRole,
        inviteCode: targetInvite || undefined,
        phone: targetPhone || undefined,
      });

      if ('needsRegistration' in res && res.needsRegistration) {
        // User logged in via Google for the first time without specifying role beforehand
        setPendingGoogleData({
          credential,
          googleUser: res.googleUser,
        });
        setPendingRole('parent');
        setNotice('Google hesabınız təsdiqləndi! Zəhmət olmasa sistemdəki rolunuzu seçin.');
        return;
      }

      if ('token' in res) {
        onAuthenticated(res as AuthSession);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google ilə daxil olma zamanı xəta baş verdi.');
    } finally {
      setBusy(false);
    }
  }

  // Mock Google Login for fast local testing before Cloud Console credentials
  async function handleMockGoogleAuth(
    role: UserRole,
    mockEmail: string,
    mockName: string,
    inviteCode?: string
  ) {
    setError('');
    setNotice('');
    setBusy(true);
    setShowGoogleGuide(false);

    try {
      const res = await api.googleAuth({
        isMock: true,
        email: mockEmail,
        name: mockName,
        role,
        inviteCode,
      });

      if ('token' in res) {
        onAuthenticated(res as AuthSession);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sınaq girişi uğursuz oldu.');
    } finally {
      setBusy(false);
    }
  }

  // Complete pending Google registration after user selects role
  async function handleCompleteGoogleRegistration(e: FormEvent) {
    e.preventDefault();
    if (!pendingGoogleData) return;

    setError('');
    setNotice('');
    setBusy(true);

    try {
      const res = await api.googleAuth({
        credential: pendingGoogleData.credential,
        isMock: pendingGoogleData.isMock,
        email: pendingGoogleData.googleUser.email,
        name: pendingGoogleData.googleUser.fullName,
        role: pendingRole,
        inviteCode: pendingInviteCode.trim() || undefined,
        phone: pendingPhone.trim() || undefined,
      });

      if ('token' in res) {
        setPendingGoogleData(null);
        onAuthenticated(res as AuthSession);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google ilə qeydiyyat zamanı xəta baş verdi.');
    } finally {
      setBusy(false);
    }
  }

  function handleGoogleButtonClick() {
    if (!googleClientId) {
      setShowGoogleGuide(true);
      return;
    }

    if (window.google?.accounts?.id) {
      setGooglePromptActive(true);
      window.google.accounts.id.prompt((notification: unknown) => {
        setGooglePromptActive(false);
      });
    } else {
      setShowGoogleGuide(true);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const session = await api.login(loginEmail.trim(), loginPassword);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Giriş zamanı xəta baş verdi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoLogin(email: string, password: string) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const session = await api.login(email, password);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sınaq girişi mümkün olmadı.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const session = await api.register({
        fullName: regName.trim(),
        email: regEmail.trim(),
        phone: regPhone.trim(),
        password: regPassword,
        role: regRole,
        inviteCode: regInviteCode.trim() || undefined,
      });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Qeydiyyat zamanı xəta baş verdi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotRequest(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setPreviewCode(null);
    setBusy(true);
    try {
      const res = await api.forgotPassword(resetEmail.trim());
      setNotice(res.message);
      if (res.previewCode) {
        setPreviewCode(res.previewCode);
      }
      setResetStep('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kod göndərilə bilmədi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetConfirm(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await api.resetPassword({
        email: resetEmail.trim(),
        code: resetCode.trim(),
        newPassword: resetNewPassword,
      });
      setNotice(res.message);
      setLoginEmail(resetEmail.trim());
      setLoginPassword('');
      setResetStep('request');
      setPreviewCode(null);
      setTab('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Şifrə yenilənə bilmədi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar */}
      <header className="w-full bg-white border-b border-slate-200 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            DərsYolu
          </span>
          <nav aria-label="Əsas keçidlər" className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => switchTab('login')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Hesaba giriş
            </button>
            <button
              type="button"
              onClick={() => switchTab('register')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Yeni qeydiyyat
            </button>
            <button
              type="button"
              onClick={() => switchTab('reset')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Şifrə bərpası
            </button>
          </nav>
          <div className="shrink-0 flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowGoogleGuide(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <GoogleIcon className="w-3.5 h-3.5" />
              <span>Google Sazlanması</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab(tab === 'register' ? 'login' : 'register')}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              {tab === 'register' ? 'Giriş et' : 'Qeydiyyat'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:px-6 lg:px-8">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left: Auth Card */}
          <section className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="mb-6">
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
                  Repetitorluq idarəetmə və tədris izləmə sistemi
                </h1>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Müəllim, valideyn və şagirdlər üçün dərs cədvəli, ödəniş nəzarəti, materiallar və irəliləyiş hesabatları bir məkanda.
                </p>
              </div>

              {/* Segmented mode selector */}
              <div
                role="tablist"
                aria-label="Hesab əməliyyatları"
                className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg mb-6"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'login'}
                  onClick={() => switchTab('login')}
                  className={`min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                    tab === 'login'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Daxil ol
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'register'}
                  onClick={() => switchTab('register')}
                  className={`min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                    tab === 'register'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Qeydiyyat
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'reset'}
                  onClick={() => switchTab('reset')}
                  className={`min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                    tab === 'reset'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Şifrə bərpası
                </button>
              </div>

              {error ? (
                <div
                  role="alert"
                  className="mb-4 px-4 py-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-lg"
                >
                  {error}
                </div>
              ) : null}

              {notice ? (
                <div
                  role="status"
                  className="mb-4 px-4 py-3 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg"
                >
                  {notice}
                </div>
              ) : null}

              {/* LOGIN TAB */}
              {tab === 'login' && (
                <div className="space-y-4">
                  {/* Google Sign In Area */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGoogleButtonClick}
                      className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 flex items-center justify-center gap-3 transition-colors shadow-sm disabled:opacity-60"
                    >
                      <GoogleIcon className="w-5 h-5 shrink-0" />
                      <span>Google hesabı ilə daxil ol</span>
                    </button>

                    {googleClientId ? (
                      <div ref={googleBtnLoginRef} className="flex justify-center my-1" />
                    ) : null}

                    <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
                      <span>Təhlükəsiz Google OAuth 2.0 girişi</span>
                      <button
                        type="button"
                        onClick={() => setShowGoogleGuide(true)}
                        className="text-blue-600 hover:underline inline-flex items-center gap-1 font-medium"
                      >
                        <HelpCircle className="w-3 h-3" />
                        <span>Sazlama bələdçisi</span>
                      </button>
                    </div>
                  </div>

                  <div className="relative my-4">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-200" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white px-2 text-slate-400">və ya e-poçt ilə</span>
                    </div>
                  </div>

                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        E-poçt ünvanı
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder="ad@numune.az"
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                          Şifrə
                        </label>
                        <button
                          type="button"
                          onClick={() => switchTab('reset')}
                          className="text-xs font-medium text-blue-700 hover:underline"
                        >
                          Şifrəni unutmusunuz?
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="login-password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full min-h-[44px] pl-10 pr-11 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Şifrəni gizlət' : 'Şifrəni göstər'}
                          aria-pressed={showPassword}
                          className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 transition-colors disabled:opacity-60"
                    >
                      {busy ? 'Yoxlanılır...' : 'Daxil ol'}
                    </button>
                  </form>
                </div>
              )}

              {/* REGISTER TAB */}
              {tab === 'register' && (
                <div className="space-y-4">
                  {/* Role selection for registration */}
                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Qeydiyyat növü (Rolunuzu seçin)
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {(['parent', 'student', 'teacher'] as const).map((r) => {
                        const label =
                          r === 'teacher' ? 'Müəllim' : r === 'parent' ? 'Valideyn' : 'Şagird';
                        return (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setRegRole(r)}
                            className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                              regRole === r
                                ? 'bg-blue-50 border-blue-700 text-blue-800 ring-1 ring-blue-700'
                                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Optional Invite code for students/parents */}
                  {regRole !== 'teacher' ? (
                    <div>
                      <label htmlFor="reg-invite-quick" className="block text-xs font-semibold text-slate-700 mb-1">
                        Dəvət kodu (müəllimdən almısınızsa)
                      </label>
                      <input
                        id="reg-invite-quick"
                        type="text"
                        value={regInviteCode}
                        onChange={(e) => setRegInviteCode(e.target.value.toUpperCase())}
                        placeholder="Məs: DY-KENAN3"
                        className="w-full min-h-[40px] px-3.5 py-1.5 text-sm font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>
                  ) : null}

                  {/* Google Sign-up Action */}
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGoogleButtonClick}
                      className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 flex items-center justify-center gap-3 transition-colors shadow-sm disabled:opacity-60"
                    >
                      <GoogleIcon className="w-5 h-5 shrink-0" />
                      <span>
                        Google ilə{' '}
                        {regRole === 'teacher'
                          ? 'Müəllim'
                          : regRole === 'parent'
                          ? 'Valideyn'
                          : 'Şagird'}{' '}
                        kimi qeydiyyatdan keç
                      </span>
                    </button>

                    {googleClientId ? (
                      <div ref={googleBtnRegRef} className="flex justify-center my-1" />
                    ) : null}

                    <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
                      <span>Google profil məlumatlarınız avtomatik əlavə olunacaq</span>
                      <button
                        type="button"
                        onClick={() => setShowGoogleGuide(true)}
                        className="text-blue-600 hover:underline inline-flex items-center gap-1 font-medium"
                      >
                        <HelpCircle className="w-3 h-3" />
                        <span>Sazlama</span>
                      </button>
                    </div>
                  </div>

                  <div className="relative my-4">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-200" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white px-2 text-slate-400">və ya əllə məlumatları doldurun</span>
                    </div>
                  </div>

                  <form onSubmit={handleRegister} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 mb-1">
                          Ad və soyad
                        </label>
                        <input
                          id="reg-name"
                          type="text"
                          required
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          placeholder="Məs: Leyla Kərimova"
                          className="w-full min-h-[40px] px-3.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                        />
                      </div>
                      <div>
                        <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                          Telefon (istəyə bağlı)
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="reg-phone"
                            type="tel"
                            value={regPhone}
                            onChange={(e) => setRegPhone(e.target.value)}
                            placeholder="+994 50 000 00 00"
                            className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1">
                        E-poçt ünvanı
                      </label>
                      <input
                        id="reg-email"
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="ad@numune.az"
                        className="w-full min-h-[40px] px-3.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                    </div>

                    <div>
                      <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 mb-1">
                        Şifrə (ən azı 6 simvol)
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="reg-password"
                          type={showRegPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          autoComplete="new-password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full min-h-[40px] pl-10 pr-11 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRegPassword((prev) => !prev)}
                          aria-label={showRegPassword ? 'Şifrəni gizlət' : 'Şifrəni göstər'}
                          aria-pressed={showRegPassword}
                          className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                        >
                          {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60"
                    >
                      {busy ? 'Hesab yaradılır...' : 'E-poçt ilə hesab yarat'}
                    </button>
                  </form>
                </div>
              )}

              {/* RESET TAB */}
              {tab === 'reset' && (
                <div className="space-y-4">
                  {resetStep === 'request' ? (
                    <form onSubmit={handleForgotRequest} className="space-y-4">
                      <div>
                        <label htmlFor="reset-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Qeydiyyatdan keçmiş e-poçt ünvanınız
                        </label>
                        <input
                          id="reset-email"
                          type="email"
                          required
                          value={resetEmail}
                          onChange={(e) => setResetEmail(e.target.value)}
                          placeholder="ad@numune.az"
                          className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60"
                      >
                        {busy ? 'Göndərilir...' : 'Bərpa kodu göndər'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleResetConfirm} className="space-y-4">
                      {previewCode ? (
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                          E-poçt xidməti test rejimində olduğu üçün təsdiq kodunuz:{' '}
                          <strong className="font-mono-num text-sm">{previewCode}</strong>
                        </div>
                      ) : null}
                      <div>
                        <label htmlFor="reset-code" className="block text-xs font-semibold text-slate-700 mb-1">
                          6 rəqəmli təsdiq kodu
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="reset-code"
                            type="text"
                            required
                            value={resetCode}
                            onChange={(e) => setResetCode(e.target.value)}
                            placeholder="123456"
                            className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                          />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="reset-new-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                          Yeni şifrə
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="reset-new-pass"
                            type={showResetPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={resetNewPassword}
                            onChange={(e) => setResetNewPassword(e.target.value)}
                            placeholder="Ən azı 6 simvol"
                            className="w-full min-h-[44px] pl-10 pr-11 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700"
                          />
                          <button
                            type="button"
                            onClick={() => setShowResetPassword((prev) => !prev)}
                            aria-label={showResetPassword ? 'Şifrəni gizlət' : 'Şifrəni göstər'}
                            aria-pressed={showResetPassword}
                            className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                          >
                            {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setResetStep('request')}
                          className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                        >
                          Geri
                        </button>
                        <button
                          type="submit"
                          disabled={busy}
                          className="flex-1 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60"
                        >
                          {busy ? 'Yenilənir...' : 'Şifrəni yenilə'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>

            {/* Quick demo account switcher */}
            <div className="mt-8 pt-5 border-t border-slate-200">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <UserCheck className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  <span>Nümunə hesablarla dərhal yoxlayın</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGoogleGuide(true)}
                  className="text-[11px] text-blue-600 hover:underline font-medium inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Google Giriş Testi</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDemoLogin('aysel@dersyolu.az', 'Muellim123!')}
                  className="min-h-[44px] px-3 py-2 text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
                >
                  <div className="text-xs font-bold text-slate-900">Müəllim paneli</div>
                  <div className="text-[11px] text-slate-500 truncate">Aysel Məmmədova</div>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDemoLogin('resad@example.com', 'Valideyn123!')}
                  className="min-h-[44px] px-3 py-2 text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
                >
                  <div className="text-xs font-bold text-slate-900">Valideyn paneli</div>
                  <div className="text-[11px] text-slate-500 truncate">Rəşad Əliyev</div>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDemoLogin('murad@example.com', 'Sagird123!')}
                  className="min-h-[44px] px-3 py-2 text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
                >
                  <div className="text-xs font-bold text-slate-900">Şagird paneli</div>
                  <div className="text-[11px] text-slate-500 truncate">Murad Əliyev</div>
                </button>
              </div>
            </div>
          </section>

          {/* Right: Editorial Image + Platform Overview */}
          <aside className="lg:col-span-6 flex flex-col bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="relative h-64 sm:h-72 lg:h-80 w-full bg-slate-100">
              {!imageFailed ? (
                <img
                  src={WORKSPACE_IMAGE}
                  alt="Repetitor və şagirdin dərs masasında birgə çalışması"
                  referrerPolicy="no-referrer"
                  onError={() => setImageFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-blue-50 text-slate-600 p-6">
                  <BookOpen className="w-10 h-10 text-blue-700 mb-2" />
                  <span className="text-sm font-semibold">DərsYolu Tədris Mühiti</span>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/80 via-slate-900/35 to-transparent p-6">
                <p className="text-white text-base sm:text-lg font-semibold [text-wrap:balance]">
                  Dərs cədvəli, ödəniş intizamı və şəffaf irəliləyiş — hamısı vahid sistemdə
                </p>
              </div>
            </div>

            <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between gap-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-700" />
                    <span>Müəllimlər üçün</span>
                  </h2>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Şagird profilləri, ödəniş dövrləri, avtomatik xatırlatma şablonları, dərs qeydləri və material paylaşımı.
                  </p>
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Valideynlər üçün</h2>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Övladınızın dərs cədvəli, ödəniş statusu, ödəniş tarixçəsi və müəllim rəylərinə tam nəzarət.
                  </p>
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Şagirdlər üçün</h2>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Dərs materialları, PDF konspektlər, video izahlar, ev tapşırıqları və irəliləyiş qrafiki.
                  </p>
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <GoogleIcon className="w-3.5 h-3.5" />
                    <span>Google ilə sürətli qeydiyyat</span>
                  </h2>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Şifrə yadda saxlamağa ehtiyac yoxdur. Bir kliklə Google hesabınızla təhlükəsiz qeydiyyatdan keçin.
                  </p>
                </div>
              </div>
              <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                <span>DərsYolu Tədris Platforması</span>
                <span>Mobil və masaüstü uyğun</span>
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* MODAL 1: Google OAuth Role Selection Modal (First-time Google login) */}
      <Modal
        open={Boolean(pendingGoogleData)}
        onClose={() => setPendingGoogleData(null)}
        title="Google Hesabı ilə Qeydiyyatı Tamamlayın"
        subtitle="Sistemdə hansı rolda fəaliyyət göstərəcəyinizi seçin"
        maxWidthClass="max-w-md"
      >
        {pendingGoogleData ? (
          <form onSubmit={handleCompleteGoogleRegistration} className="space-y-4">
            <div className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
              {pendingGoogleData.googleUser.avatarUrl ? (
                <img
                  src={pendingGoogleData.googleUser.avatarUrl}
                  alt={pendingGoogleData.googleUser.fullName}
                  className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-blue-100 text-blue-800 font-bold flex items-center justify-center shrink-0">
                  {pendingGoogleData.googleUser.fullName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-900 truncate">
                  {pendingGoogleData.googleUser.fullName}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {pendingGoogleData.googleUser.email}
                </div>
              </div>
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Rolunuzu seçin:
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['parent', 'student', 'teacher'] as const).map((r) => {
                  const label = r === 'teacher' ? 'Müəllim' : r === 'parent' ? 'Valideyn' : 'Şagird';
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setPendingRole(r)}
                      className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        pendingRole === r
                          ? 'bg-blue-50 border-blue-700 text-blue-800 ring-1 ring-blue-700'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {pendingRole !== 'teacher' ? (
              <div>
                <label htmlFor="pending-invite" className="block text-xs font-semibold text-slate-700 mb-1">
                  Müəllimdən aldığınız Dəvət Kodu (varsa)
                </label>
                <input
                  id="pending-invite"
                  type="text"
                  value={pendingInviteCode}
                  onChange={(e) => setPendingInviteCode(e.target.value.toUpperCase())}
                  placeholder="Məs: DY-KENAN3"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Dəvət kodunuz varsa daxil edin, profiliniz dərhal müəlliminizə bağlanacaq.
                </p>
              </div>
            ) : null}

            <div>
              <label htmlFor="pending-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                Əlaqə nömrəniz (istəyə bağlı)
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="pending-phone"
                  type="tel"
                  value={pendingPhone}
                  onChange={(e) => setPendingPhone(e.target.value)}
                  placeholder="+994 50 000 00 00"
                  className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingGoogleData(null)}
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Ləğv et
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60"
              >
                {busy ? 'Tamamlanır...' : 'Qeydiyyatı tamamla'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* MODAL 2: Google OAuth Configuration Guide & Instant Demo Test */}
      <Modal
        open={showGoogleGuide}
        onClose={() => setShowGoogleGuide(false)}
        title="Google Hesabı ilə Giriş və Qeydiyyat"
        subtitle="Google Cloud Console sazlanması və dərhal sınaq rejimi"
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-5 text-sm text-slate-700">
          <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl flex items-start gap-3">
            <GoogleIcon className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="text-xs text-blue-900 leading-relaxed">
              <strong>Status: </strong>
              {googleClientId ? (
                <span className="text-emerald-700 font-semibold">
                  Google Client ID sazlanıb ({googleClientId.slice(0, 16)}...)
                </span>
              ) : (
                <span className="text-amber-800">
                  Layihədə <code>GOOGLE_CLIENT_ID</code> hələ daxil edilməyib. Aşağıdakı təlimatla asanlıqla əlavə edə bilərsiniz.
                </span>
              )}
            </div>
          </div>

          <div>
            <h3 className="font-bold text-slate-900 mb-2 flex items-center gap-2">
              <span>Google Cloud Console-dan Client ID necə alınır?</span>
            </h3>
            <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm text-slate-600 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <li>
                <a
                  href="https://console.cloud.google.com/apis/credentials"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-700 font-semibold underline inline-flex items-center gap-1"
                >
                  Google Cloud Console Credentials səhifəsinə daxil olun
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </li>
              <li>
                <strong>Create Credentials</strong> düyməsinə klikləyin və <strong>OAuth client ID</strong> seçin.
              </li>
              <li>
                Application type: <strong>Web application</strong> seçin.
              </li>
              <li>
                <strong>Authorized JavaScript origins</strong> bölməsinə əlavə edin:
                <div className="mt-1 font-mono text-xs bg-white p-2 rounded border border-slate-300 text-slate-800 select-all">
                  http://localhost:3000
                </div>
              </li>
              <li>
                Yaradılan <strong>Client ID</strong>-ni kopyalayın və layihənin kök qovluğundakı <code>.env</code> faylında qeyd edin:
                <div className="mt-1 font-mono text-xs bg-white p-2 rounded border border-slate-300 text-slate-800 select-all">
                  GOOGLE_CLIENT_ID=sizin_client_id_burada.apps.googleusercontent.com
                </div>
              </li>
              <li>Serveri yenidən başladın. Düymə birbaşa Google pəncərəsini açacaq!</li>
            </ol>
          </div>

          <div className="pt-3 border-t border-slate-200">
            <div className="mb-2">
              <span className="font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>Dərhal sınaq rejimi (Google olmadan bir kliklə yoxlayın)</span>
              </span>
              <p className="text-xs text-slate-500 mt-0.5">
                Google Console sazlamadan öncə sistemin necə işlədiyini görmək üçün sınaq profilini seçin:
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleMockGoogleAuth(
                    'teacher',
                    'google.muellim@dersyolu.az',
                    'Nərmin Məmmədli (Google Müəllim)'
                  )
                }
                className="p-3 text-left bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded-xl transition-all"
              >
                <div className="text-xs font-bold text-slate-900">Müəllim kimi</div>
                <div className="text-[11px] text-slate-500 truncate">Nərmin Məmmədli</div>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleMockGoogleAuth(
                    'parent',
                    'google.valideyn@dersyolu.az',
                    'Elmir Quliyev (Google Valideyn)'
                  )
                }
                className="p-3 text-left bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded-xl transition-all"
              >
                <div className="text-xs font-bold text-slate-900">Valideyn kimi</div>
                <div className="text-[11px] text-slate-500 truncate">Elmir Quliyev</div>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleMockGoogleAuth(
                    'student',
                    'google.sagird@dersyolu.az',
                    'Kamran Quliyev (Google Şagird)'
                  )
                }
                className="p-3 text-left bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded-xl transition-all"
              >
                <div className="text-xs font-bold text-slate-900">Şagird kimi</div>
                <div className="text-[11px] text-slate-500 truncate">Kamran Quliyev</div>
              </button>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setShowGoogleGuide(false)}
              className="min-h-[40px] px-5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              Bağla
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

