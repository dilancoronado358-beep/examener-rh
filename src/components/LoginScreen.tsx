import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Loader2,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BRANDING, SUPABASE_CONFIG } from '../config/branding';
import {
  adminLogin,
  candidateLogin,
  candidateRegister,
  checkSystemHealth,
  listPublicPositions,
  type PublicPositionOption,
  type SystemHealth,
} from '../lib/supabase';
import type { AdminSession, CandidateSession } from '../types';

interface LoginScreenProps {
  onAdminAuthenticated: (session: AdminSession) => void;
  onCandidateAuthenticated: (session: CandidateSession) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onAdminAuthenticated,
  onCandidateAuthenticated,
}) => {
  const params = new URLSearchParams(window.location.search);
  const initialCode = params.get('codigo') || '';
  const initialPosition = params.get('vacante') || '';
  const initialPortal = initialCode || initialPosition ? 'candidate' : 'admin';

  const [portalMode, setPortalMode] = useState<'admin' | 'candidate'>(initialPortal);
  const [candidateSubMode, setCandidateSubMode] = useState<'code' | 'register'>(
    initialCode ? 'code' : initialPosition ? 'register' : 'code'
  );

  // Admin form
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Candidate code form
  const [accessCode, setAccessCode] = useState(initialCode);
  const [identifier, setIdentifier] = useState('');

  // Candidate self-registration
  const [publicPositions, setPublicPositions] = useState<PublicPositionOption[]>([]);
  const [selectedPositionId, setSelectedPositionId] = useState(initialPosition || 'pos-asesora-comercial');
  const [fullName, setFullName] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [yearsExperience, setYearsExperience] = useState('1 a 3 años');

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [sqlContent, setSqlContent] = useState<string>('');
  const [copiedSql, setCopiedSql] = useState(false);

  const loadHealthAndPositions = async () => {
    const h = await checkSystemHealth();
    setHealth(h);
    if (h.schemaInstalled) {
      try {
        const list = await listPublicPositions();
        setPublicPositions(list);
        if (list.length > 0 && !list.some((p) => p.id === selectedPositionId)) {
          setSelectedPositionId(list[0].id);
        }
      } catch {
        // Ignore
      }
    }
  };

  useEffect(() => {
    loadHealthAndPositions();
  }, []);

  const openSqlModal = async () => {
    setShowSqlModal(true);
    if (!sqlContent) {
      try {
        const res = await fetch('/schema.sql');
        if (res.ok) setSqlContent(await res.text());
        else setSqlContent('-- Abre el archivo supabase/schema.sql en la carpeta del proyecto.');
      } catch {
        setSqlContent('-- Abre el archivo supabase/schema.sql en la carpeta del proyecto.');
      }
    }
  };

  const handleCopySql = async () => {
    if (!sqlContent) return;
    await navigator.clipboard.writeText(sqlContent);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2500);
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('Por favor ingresa tu usuario y contraseña.');
      return;
    }
    setLoading(true);
    try {
      const session = await adminLogin(username.trim(), password, rememberMe);
      onAdminAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setLoading(false);
    }
  };

  const handleCandidateCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!accessCode.trim() || !identifier.trim()) {
      setError('Ingresa tu código de evaluación y tu documento de identidad o correo.');
      return;
    }
    setLoading(true);
    try {
      const session = await candidateLogin(accessCode.trim(), identifier.trim());
      onCandidateAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo validar tu acceso.');
    } finally {
      setLoading(false);
    }
  };

  const handleCandidateRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !documentId.trim() || !email.trim() || !phone.trim()) {
      setError('Completa todos los campos obligatorios para comenzar tus evaluaciones.');
      return;
    }
    setLoading(true);
    try {
      const session = await candidateRegister({
        position_id: selectedPositionId,
        full_name: fullName.trim(),
        document_id: documentId.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city: city.trim() || undefined,
        years_experience: yearsExperience,
      });
      onCandidateAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar tu registro.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-white text-zinc-950 flex flex-col justify-between">
      {/* Crisp All-White Institutional Top Bar */}
      <header className="w-full border-b border-zinc-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src={BRANDING.symbolLogoUrl}
              alt="Símbolo Corporativo"
              className="h-7 w-7 object-contain"
            />
            <div className="h-4 w-px bg-zinc-200" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-600">
              Dirección de Recursos Humanos
            </span>
          </div>

          <span className="hidden sm:inline text-[11px] uppercase tracking-[0.14em] text-zinc-400">
            Sistema Corporativo de Selección
          </span>
        </div>
      </header>

      {/* Main Pure White Centered Formal Card */}
      <main className="flex-1 flex flex-col items-center justify-center px-3.5 sm:px-4 py-6 sm:py-10 bg-[#FAFAFA]">
        <div
          className={`w-full ${
            portalMode === 'candidate' && candidateSubMode === 'register'
              ? 'max-w-[540px]'
              : 'max-w-[430px]'
          } bg-white border border-zinc-200 rounded-md px-5 py-7 sm:px-10 sm:py-10 shadow-[0_1px_4px_rgba(0,0,0,0.03)] transition-all`}
        >
          {/* Corporate Logo — Generous clean sizing directly on pure white */}
          <div className="flex flex-col items-center text-center pb-5 mb-5 sm:pb-6 sm:mb-6 border-b border-zinc-200">
            <img
              src={BRANDING.mainLogoUrl}
              alt="Logo Corporativo"
              className="h-20 sm:h-24 w-auto object-contain"
            />
            <h1 className="mt-3 text-lg font-semibold tracking-tight text-zinc-950">
              {portalMode === 'admin' ? 'Acceso Administrativo' : 'Portal de Evaluaciones'}
            </h1>
            <p className="mt-1 text-xs text-zinc-500">
              {portalMode === 'admin'
                ? 'Ingrese sus credenciales autorizadas de Recursos Humanos'
                : 'Ingrese con su código asignado o regístrese en la convocatoria vigente'}
            </p>
          </div>

          {/* Crisp Underline Tab Bar */}
          <div className="grid grid-cols-2 border-b border-zinc-200 mb-6">
            <button
              type="button"
              onClick={() => {
                setPortalMode('admin');
                setError(null);
              }}
              className={`pb-3 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition ${
                portalMode === 'admin'
                  ? 'border-black text-black'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Administrador
            </button>
            <button
              type="button"
              onClick={() => {
                setPortalMode('candidate');
                setError(null);
              }}
              className={`pb-3 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition ${
                portalMode === 'candidate'
                  ? 'border-black text-black'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Postulantes
            </button>
          </div>

          {/* Pending SQL Setup Notice */}
          {health && !health.schemaInstalled && (
            <div className="mb-5 rounded border border-zinc-300 bg-zinc-50 p-3.5 text-xs text-zinc-700">
              <p className="font-semibold text-zinc-950">Base de datos pendiente de inicialización</p>
              <p className="mt-1 text-zinc-600 leading-relaxed">
                Ejecute <code className="font-semibold text-zinc-900">supabase/schema.sql</code> en el SQL
                Editor de Supabase para habilitar el sistema.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={openSqlModal}
                  className="corp-btn-primary rounded px-3 py-1.5 text-[11px] font-medium inline-flex items-center gap-1.5"
                >
                  <Database className="w-3 h-3" />
                  Ver / Copiar SQL
                </button>
                <button
                  type="button"
                  onClick={loadHealthAndPositions}
                  className="corp-btn-secondary rounded px-3 py-1.5 text-[11px] font-medium"
                >
                  Verificar conexión
                </button>
              </div>
            </div>
          )}

          {/* Error Notice */}
          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {/* ==================== ADMIN FORM ==================== */}
          {portalMode === 'admin' && (
            <form onSubmit={handleAdminSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-username"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1.5"
                >
                  Usuario
                </label>
                <input
                  id="admin-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ej. Dilan1901"
                  className="corp-input w-full rounded px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1.5"
                >
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Ingrese su contraseña"
                    className="corp-input w-full rounded px-3.5 py-2.5 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label="Mostrar u ocultar contraseña"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-black transition"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-zinc-600 hover:text-black">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={rememberMe}
                    onClick={() => setRememberMe((r) => !r)}
                    className={`w-4 h-4 rounded-sm border flex items-center justify-center transition ${
                      rememberMe
                        ? 'bg-black border-black text-white'
                        : 'bg-white border-zinc-300 text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3 stroke-[3]" />
                  </button>
                  <span>Mantener sesión</span>
                </label>

                <button
                  type="button"
                  onClick={() => setShowForgotModal(true)}
                  className="text-zinc-500 hover:text-black font-medium transition"
                >
                  ¿Olvidó su contraseña?
                </button>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="corp-btn-primary w-full rounded py-3 text-xs font-semibold uppercase tracking-[0.16em] flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Verificando...
                    </>
                  ) : (
                    'Ingresar'
                  )}
                </button>
              </div>
            </form>
          )}

          {/* ==================== CANDIDATE FORM ==================== */}
          {portalMode === 'candidate' && (
            <div>
              <div className="mb-5 grid grid-cols-2 border border-zinc-200 rounded overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setCandidateSubMode('code');
                    setError(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium transition ${
                    candidateSubMode === 'code'
                      ? 'bg-black text-white'
                      : 'bg-white text-zinc-600 hover:text-black'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Código de acceso
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCandidateSubMode('register');
                    setError(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium border-l border-zinc-200 transition ${
                    candidateSubMode === 'register'
                      ? 'bg-black text-white'
                      : 'bg-white text-zinc-600 hover:text-black'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Registro a vacante
                </button>
              </div>

              {candidateSubMode === 'code' ? (
                <form onSubmit={handleCandidateCodeSubmit} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1.5">
                      Código de evaluación
                    </label>
                    <input
                      type="text"
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                      placeholder="Ej. AS-7F3A21"
                      className="corp-input w-full rounded px-3.5 py-2.5 text-sm uppercase tracking-widest placeholder:normal-case placeholder:tracking-normal"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1.5">
                      Documento de identidad o correo
                    </label>
                    <input
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Cédula / DNI o correo registrado"
                      className="corp-input w-full rounded px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={loading}
                      className="corp-btn-primary w-full rounded py-3 text-xs font-semibold uppercase tracking-[0.14em] flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Verificando...
                        </>
                      ) : (
                        'Acceder a Evaluaciones'
                      )}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleCandidateRegisterSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1">
                      Vacante *
                    </label>
                    <select
                      value={selectedPositionId}
                      onChange={(e) => setSelectedPositionId(e.target.value)}
                      className="corp-input w-full rounded px-3 py-2 text-sm"
                    >
                      {publicPositions.length > 0 ? (
                        publicPositions.map((pos) => (
                          <option key={pos.id} value={pos.id}>
                            {pos.title} — {pos.department} ({pos.exam_count} pruebas)
                          </option>
                        ))
                      ) : (
                        <option value="pos-asesora-comercial">
                          Asesora Comercial — Dirección Comercial y Ventas
                        </option>
                      )}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1">
                        Nombre completo *
                      </label>
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Nombres y apellidos"
                        className="corp-input w-full rounded px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1">
                        Documento / Cédula *
                      </label>
                      <input
                        type="text"
                        value={documentId}
                        onChange={(e) => setDocumentId(e.target.value)}
                        placeholder="Número de identificación"
                        className="corp-input w-full rounded px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1">
                        Correo electrónico *
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="correo@ejemplo.com"
                        className="corp-input w-full rounded px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1">
                        Teléfono / WhatsApp *
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+57 300 000 0000"
                        className="corp-input w-full rounded px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1">
                        Ciudad
                      </label>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Ciudad actual"
                        className="corp-input w-full rounded px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-600 mb-1">
                        Experiencia comercial
                      </label>
                      <select
                        value={yearsExperience}
                        onChange={(e) => setYearsExperience(e.target.value)}
                        className="corp-input w-full rounded px-3 py-2 text-sm"
                      >
                        <option value="Sin experiencia previa">Sin experiencia previa</option>
                        <option value="Menos de 1 año">Menos de 1 año</option>
                        <option value="1 a 3 años">1 a 3 años</option>
                        <option value="3 a 5 años">3 a 5 años</option>
                        <option value="Más de 5 años">Más de 5 años</option>
                      </select>
                    </div>
                  </div>

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={loading}
                      className="corp-btn-primary w-full rounded py-3 text-xs font-semibold uppercase tracking-[0.14em] flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Registrando...
                        </>
                      ) : (
                        'Comenzar Evaluación'
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Institutional White Footer */}
      <footer className="w-full border-t border-zinc-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-zinc-500">
          <span>Uso Corporativo Confidencial · Evaluación Psicométrica y Comercial</span>
          <div className="flex items-center gap-1.5">
            {health?.schemaInstalled ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-zinc-900" />
                <span className="text-zinc-700 font-medium">
                  Base de datos conectada ({health.exams_count} exámenes · {health.questions_count} preguntas)
                </span>
              </>
            ) : (
              <button
                type="button"
                onClick={openSqlModal}
                className="inline-flex items-center gap-1.5 text-zinc-800 hover:text-black font-medium underline underline-offset-2"
              >
                <Database className="w-3.5 h-3.5" />
                Instalar script SQL en Supabase
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="corp-card max-w-md w-full rounded-md p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 mb-4">
              <div className="flex items-center gap-2 text-zinc-950 font-semibold text-sm">
                <HelpCircle className="w-4 h-4" />
                <span>Recuperación de acceso administrativo</span>
              </div>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="text-zinc-400 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-600 leading-relaxed">
              Las contraseñas administrativas pueden restablecerse desde el módulo de{' '}
              <strong>Configuración</strong> o ejecutando la siguiente consulta en el{' '}
              <strong>SQL Editor de Supabase</strong>:
            </p>
            <div className="mt-3 rounded bg-zinc-950 p-3 text-[11px] font-mono text-zinc-200 overflow-x-auto">
              UPDATE public.hr_admins SET password_hash = crypt(&apos;NuevaClave123&apos;, gen_salt(&apos;bf&apos;))
              WHERE username = &apos;Dilan1901&apos;;
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="corp-btn-primary rounded px-5 py-2 text-xs font-medium"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Supabase SQL Modal */}
      {showSqlModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="corp-card max-w-3xl w-full max-h-[85vh] flex flex-col rounded-md overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 bg-white">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 flex items-center gap-2">
                  <Database className="w-4 h-4" />
                  Script SQL de Instalación para Supabase
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5 font-mono">{SUPABASE_CONFIG.url}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowSqlModal(false)}
                className="text-zinc-400 hover:text-black"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-3.5 bg-zinc-50 border-b border-zinc-200 text-xs text-zinc-700 space-y-1">
              <p>
                <strong>1.</strong> Ingrese a Supabase → <strong>SQL Editor</strong> → <strong>New query</strong>.
              </p>
              <p>
                <strong>2.</strong> Copie el script completo y haga clic en <strong>RUN</strong>.
              </p>
              <p>
                <strong>3.</strong> Recargue esta página e ingrese con el usuario <code>Dilan1901</code>.
              </p>
            </div>

            <div className="flex-1 overflow-auto p-4 bg-zinc-950">
              <pre className="text-[11px] leading-relaxed font-mono text-zinc-200 whitespace-pre-wrap">
                {sqlContent || 'Cargando script SQL...'}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-zinc-200 bg-white">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="corp-btn-primary rounded px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  {copiedSql ? <ClipboardCheck className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedSql ? 'SQL Copiado' : 'Copiar SQL completo'}
                </button>
                <a
                  href="/schema.sql"
                  download="supabase-rrhh-schema.sql"
                  className="corp-btn-secondary rounded px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  Descargar .sql
                </a>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await loadHealthAndPositions();
                  setShowSqlModal(false);
                }}
                className="corp-btn-secondary rounded px-4 py-2 text-xs font-medium"
              >
                Verificar conexión
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
