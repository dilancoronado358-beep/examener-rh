import React, { useState } from 'react';
import {
  Award,
  BookOpen,
  Brain,
  Briefcase,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  FileEdit,
  Headphones,
  HeartHandshake,
  LogOut,
  Play,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { BRANDING } from '../../config/branding';
import { CATEGORY_LABELS } from '../../lib/seedData';
import type { CandidateSession, Exam, ExamAttempt, ExamCategory } from '../../types';

interface CandidateDashboardProps {
  session: CandidateSession;
  onStartExam: (exam: Exam) => void;
  onRefreshSession: () => Promise<void>;
  onLogout: () => void;
}

const CATEGORY_ICONS: Record<ExamCategory, React.ReactNode> = {
  personalidad: <Brain className="w-4 h-4 text-zinc-900" />,
  disc: <UserCheck className="w-4 h-4 text-zinc-900" />,
  inteligencia_emocional: <HeartHandshake className="w-4 h-4 text-zinc-900" />,
  cognitivo: <Sparkles className="w-4 h-4 text-zinc-900" />,
  calculo: <Calculator className="w-4 h-4 text-zinc-900" />,
  ventas: <Briefcase className="w-4 h-4 text-zinc-900" />,
  atencion_cliente: <Headphones className="w-4 h-4 text-zinc-900" />,
  etica: <Scale className="w-4 h-4 text-zinc-900" />,
  practico: <FileEdit className="w-4 h-4 text-zinc-900" />,
};

export const CandidateDashboard: React.FC<CandidateDashboardProps> = ({
  session,
  onStartExam,
  onRefreshSession,
  onLogout,
}) => {
  const { candidate, position, exams, attempts } = session;
  const [copiedCode, setCopiedCode] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const attemptMap = new Map<string, ExamAttempt>();
  for (const att of attempts) {
    attemptMap.set(att.exam_id, att);
  }

  const completedExams = exams.filter((e) => {
    const att = attemptMap.get(e.id);
    return att && (att.status === 'completado' || att.status === 'pendiente_revision');
  });

  const progressPct = exams.length > 0 ? Math.round((completedExams.length / exams.length) * 100) : 0;
  const allCompleted = exams.length > 0 && completedExams.length === exams.length;
  const remainingMinutes = exams
    .filter((e) => {
      const att = attemptMap.get(e.id);
      return !att || att.status === 'en_progreso';
    })
    .reduce((sum, e) => sum + e.duration_minutes, 0);

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(candidate.access_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshSession();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-950">
      {/* Crisp White Corporate Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white">
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <img
              src={BRANDING.mainLogoUrl}
              alt="Logo Corporativo"
              className="h-10 sm:h-12 w-auto object-contain shrink-0"
            />
            <div className="hidden sm:block h-5 w-px bg-zinc-200" />
            <div className="hidden sm:block min-w-0">
              <p className="text-xs font-semibold text-black truncate">Portal de Evaluaciones RRHH</p>
              <p className="text-[11px] text-zinc-500 truncate">Vacante: {position.title}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCode}
              title="Copiar tu código de acceso"
              className="corp-btn-secondary inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-[11px] sm:text-xs font-mono text-zinc-900"
            >
              <span>{candidate.access_code}</span>
              {copiedCode ? (
                <ClipboardCheck className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3 h-3 text-zinc-500" />
              )}
            </button>

            <button
              type="button"
              onClick={handleRefresh}
              className="corp-btn-secondary p-1.5 sm:p-2 rounded text-zinc-700"
              title="Actualizar estado"
            >
              <RefreshCw className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="corp-btn-secondary inline-flex items-center gap-1.5 rounded px-2.5 sm:px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:text-black"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Welcome & Progress Executive Box */}
        <section className="corp-card rounded-md p-6 sm:p-8">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-1.5 max-w-2xl">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500 flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-zinc-800" />
                Proceso de Selección · {position.title}
              </p>
              <h1 className="text-2xl font-semibold tracking-tight text-black">
                Bienvenida, {candidate.full_name.split(' ')[0]}
              </h1>
              <p className="text-sm text-zinc-600 leading-relaxed">
                {position.description ||
                  'Completa cada una de las evaluaciones asignadas a tu proceso. Puedes rendirlas en el orden que prefieras y tu progreso se guarda automáticamente.'}
              </p>
            </div>

            <div className="rounded bg-zinc-50 border border-zinc-200 p-4 sm:p-5 w-full lg:w-[290px] shrink-0">
              <div className="flex items-center justify-between text-xs text-zinc-600 mb-2">
                <span className="font-medium">Progreso general</span>
                <span className="font-semibold text-zinc-950 tabular-nums">
                  {completedExams.length} / {exams.length} ({progressPct}%)
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-zinc-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-zinc-950 transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500">
                <span className="flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  Tiempo restante estimado:
                </span>
                <span className="text-zinc-900 font-semibold tabular-nums">
                  {allCompleted ? 'Finalizado' : `${remainingMinutes} min`}
                </span>
              </div>
            </div>
          </div>

          {allCompleted ? (
            <div className="mt-6 rounded-xl border border-zinc-900 bg-zinc-950 text-white p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <div className="w-11 h-11 rounded-lg bg-white text-zinc-950 flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-white">
                  Proceso de evaluación completado satisfactoriamente
                </h2>
                <p className="text-xs sm:text-sm text-zinc-300 mt-1 leading-relaxed">
                  Tus resultados fueron registrados de forma confidencial en Recursos Humanos. Nuestro equipo revisará
                  tu informe integral y te contactará a <strong>{candidate.email}</strong> o{' '}
                  <strong>{candidate.phone}</strong>.
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-6 rounded-xl border border-zinc-200 bg-zinc-50 p-4 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-600">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-zinc-900 shrink-0" />
                <span>
                  <strong className="text-zinc-950">Requisito obligatorio:</strong> Debes conceder permiso y mantener
                  tu <strong>cámara encendida</strong> durante toda la prueba sin cambiar de pestaña ni aplicación (sin
                  cámara activa no podrás iniciar ni continuar).
                </span>
              </div>
              <div className="flex items-center gap-2 text-zinc-500">
                <BookOpen className="w-4 h-4 text-zinc-700 shrink-0" />
                <span>
                  Código para retomar: <strong className="text-zinc-950 font-mono">{candidate.access_code}</strong>
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Exams Grid */}
        <section>
          <div className="flex flex-wrap items-end justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-950">
                Batería de Evaluaciones Asignadas ({exams.length})
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Evaluaciones psicológicas, conductuales, cognitivas, comerciales, éticas y prácticas
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {exams.map((exam, index) => {
              const attempt = attemptMap.get(exam.id);
              const isCompleted =
                attempt && (attempt.status === 'completado' || attempt.status === 'pendiente_revision');
              const isInProgress = attempt && attempt.status === 'en_progreso';
              const qCount = exam.questions?.length ?? exam.question_count ?? 0;

              return (
                <div
                  key={exam.id}
                  className={`corp-card rounded-xl p-5 flex flex-col justify-between transition ${
                    isCompleted ? 'bg-zinc-50/70' : 'hover:border-zinc-400'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-3.5">
                      <div className="w-9 h-9 rounded-lg bg-zinc-100 border border-zinc-200 flex items-center justify-center shrink-0">
                        {CATEGORY_ICONS[exam.category] || <BookOpen className="w-4 h-4 text-zinc-900" />}
                      </div>

                      {isCompleted ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-zinc-950 text-white px-2.5 py-1 text-[11px] font-medium">
                          <CheckCircle2 className="w-3 h-3" />
                          Completado
                        </span>
                      ) : isInProgress ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-medium text-amber-900">
                          En progreso
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-zinc-100 border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-600">
                          Módulo {index + 1}
                        </span>
                      )}
                    </div>

                    <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500 font-semibold">
                      {CATEGORY_LABELS[exam.category] || exam.category}
                    </p>
                    <h3 className="mt-1 text-sm font-semibold text-zinc-950 leading-snug">
                      {exam.short_title}
                    </h3>
                    <p className="mt-2 text-xs text-zinc-600 leading-relaxed line-clamp-3">
                      {exam.description}
                    </p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-zinc-100">
                    <div className="flex items-center justify-between text-xs text-zinc-500 mb-3.5 tabular-nums">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        {exam.duration_minutes} minutos
                      </span>
                      <span>{qCount} preguntas</span>
                    </div>

                    {isCompleted ? (
                      <div className="w-full rounded-lg bg-zinc-100 border border-zinc-200 py-2 px-4 text-center text-xs font-medium text-zinc-600">
                        Evaluación enviada correctamente
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onStartExam(exam)}
                        className="corp-btn-primary w-full rounded-lg py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-2"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        {isInProgress ? 'Continuar Evaluación' : 'Iniciar Evaluación'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
