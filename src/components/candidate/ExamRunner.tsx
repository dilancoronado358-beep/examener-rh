import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Info,
  Loader2,
  Lock,
  Save,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { BRANDING } from '../../config/branding';
import { buildDiagnosticReport, evaluateExamAttempt } from '../../lib/scoring';
import { candidateSaveProgress, candidateSubmitExam } from '../../lib/supabase';
import type {
  CandidateSession,
  DiscTrait,
  Exam,
  ExamAnswerInput,
  ExamAttempt,
  Question,
} from '../../types';

interface ExamRunnerProps {
  session: CandidateSession;
  exam: Exam;
  existingAttempt?: ExamAttempt;
  onExit: () => void;
  onSubmitted: (updatedSession: CandidateSession) => void;
}

const LIKERT_SCALE = [
  { value: 1, label: 'Totalmente en desacuerdo', short: '1' },
  { value: 2, label: 'En desacuerdo', short: '2' },
  { value: 3, label: 'Neutral / A veces', short: '3' },
  { value: 4, label: 'De acuerdo', short: '4' },
  { value: 5, label: 'Totalmente de acuerdo', short: '5' },
];

const MAX_ALLOWED_LEAVES = 2; // 1ra salida = alerta última oportunidad; 2da salida = cierre y envío automático
const VIOLATION_COOLDOWN_MS = 2500; // Evita doble conteo simultáneo de blur + visibilitychange

export const ExamRunner: React.FC<ExamRunnerProps> = ({
  session,
  exam,
  existingAttempt,
  onExit,
  onSubmitted,
}) => {
  const questions: Question[] = useMemo(
    () => [...(exam.questions || [])].sort((a, b) => a.order_index - b.order_index),
    [exam.questions]
  );

  const [answers, setAnswers] = useState<Record<string, ExamAnswerInput>>(() => {
    const initial: Record<string, ExamAnswerInput> = {};
    if (existingAttempt?.answers) {
      for (const a of existingAttempt.answers) {
        initial[a.question_id] = {
          question_id: a.question_id,
          selected_option_id: a.selected_option_id ?? null,
          likert_value: a.likert_value ?? null,
          disc_most_trait: a.disc_most_trait ?? null,
          disc_least_trait: a.disc_least_trait ?? null,
          text_answer: a.text_answer ?? null,
        };
      }
    }
    return initial;
  });

  const [showInstructions, setShowInstructions] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(existingAttempt?.duration_seconds || 0);
  const [tabSwitches, setTabSwitches] = useState(existingAttempt?.tab_switches || 0);
  const [copyAttempts, setCopyAttempts] = useState(existingAttempt?.copy_attempts || 0);

  // Strict Anti-Cheat Modals & Feedback
  const [showStrikeWarningModal, setShowStrikeWarningModal] = useState(false);
  const [terminatedByProctor, setTerminatedByProctor] = useState(false);
  const [terminatedSessionCache, setTerminatedSessionCache] = useState<CandidateSession | null>(null);
  const [copyBlockedNotice, setCopyBlockedNotice] = useState<string | null>(null);
  const [mobileMapOpen, setMobileMapOpen] = useState(false);

  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [showConfirmSubmit, setShowConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const totalSecondsAllowed = exam.duration_minutes * 60;
  const remainingSeconds = Math.max(0, totalSecondsAllowed - elapsedSeconds);
  const isTimeWarning = remainingSeconds <= 180 && remainingSeconds > 60;
  const isTimeCritical = remainingSeconds <= 60;

  const answersRef = useRef(answers);
  const elapsedRef = useRef(elapsedSeconds);
  const tabSwitchesRef = useRef(tabSwitches);
  const copyAttemptsRef = useRef(copyAttempts);
  const submittedOnceRef = useRef(false);
  const lastViolationAtRef = useRef(0);
  const examStartedAtRef = useRef(0);

  answersRef.current = answers;
  elapsedRef.current = elapsedSeconds;
  tabSwitchesRef.current = tabSwitches;
  copyAttemptsRef.current = copyAttempts;

  const isQuestionAnswered = useCallback((q: Question, ans?: ExamAnswerInput): boolean => {
    if (!ans) return false;
    if (q.question_type === 'likert') return Boolean(ans.likert_value);
    if (q.question_type === 'disc_choice') return Boolean(ans.disc_most_trait && ans.disc_least_trait);
    if (q.question_type === 'open_text') return Boolean(ans.text_answer && ans.text_answer.trim().length >= 10);
    return Boolean(ans.selected_option_id);
  }, []);

  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q, answers[q.id])).length,
    [questions, answers, isQuestionAnswered]
  );

  const flashCopyNotice = useCallback((msg: string) => {
    setCopyBlockedNotice(msg);
    window.setTimeout(() => {
      setCopyBlockedNotice((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const saveDraft = useCallback(
    async (overrideTabSwitches?: number) => {
      if (showInstructions || submittedOnceRef.current) return;
      setSaving(true);
      try {
        await candidateSaveProgress(
          session.candidate.access_code,
          exam.id,
          Object.values(answersRef.current),
          elapsedRef.current,
          overrideTabSwitches ?? tabSwitchesRef.current,
          copyAttemptsRef.current
        );
        setLastSavedAt(
          new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
        );
      } catch {
        // Silent retry on next save
      } finally {
        setSaving(false);
      }
    },
    [exam.id, session.candidate.access_code, showInstructions]
  );

  const handleFinalSubmit = useCallback(
    async (options?: { forcedByProctor?: boolean; overrideTabSwitches?: number }) => {
      if (submittedOnceRef.current) return;
      submittedOnceRef.current = true;
      setSubmitting(true);
      setSubmitError(null);

      const finalTabSwitches = options?.overrideTabSwitches ?? tabSwitchesRef.current;
      const forced = Boolean(options?.forcedByProctor);

      try {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      } catch {
        // Ignore fullscreen exit errors
      }

      try {
        const answerList = Object.values(answersRef.current);
        const scored = evaluateExamAttempt(exam, answerList);

        if (forced) {
          const proctorFlag = `Examen "${exam.short_title}" finalizado automáticamente tras detectar 2 salidas de ventana/pestaña (posible consulta externa o uso de IA).`;
          scored.interpretation.red_flags = [
            proctorFlag,
            ...(scored.interpretation.red_flags || []),
          ];
          scored.interpretation.risks = [
            proctorFlag,
            ...(scored.interpretation.risks || []),
          ];
          scored.interpretation.summary = `[CIERRE AUTOMÁTICO POR SALIDA REITERADA] ${scored.interpretation.summary}`;
        }

        const syntheticAttempt: ExamAttempt = {
          id: existingAttempt?.id || 'pending',
          candidate_id: session.candidate.id,
          exam_id: exam.id,
          status: scored.manual_review_pending ? 'pendiente_revision' : 'completado',
          started_at: existingAttempt?.started_at || new Date().toISOString(),
          completed_at: new Date().toISOString(),
          duration_seconds: elapsedRef.current,
          tab_switches: finalTabSwitches,
          copy_attempts: copyAttemptsRef.current,
          raw_score: scored.raw_score,
          max_score: scored.max_score,
          percentage: scored.percentage,
          dimension_scores: scored.dimension_scores,
          interpretation: scored.interpretation,
          manual_review_pending: scored.manual_review_pending,
          answers: scored.graded_answers,
        };

        const mergedAttempts = [
          ...session.attempts.filter((a) => a.exam_id !== exam.id),
          syntheticAttempt,
        ];

        const diagnostic = buildDiagnosticReport({
          candidate: session.candidate,
          position: session.position,
          exams: session.exams,
          attempts: mergedAttempts,
        });

        const allExamsCompleted = diagnostic.completedCount >= session.exams.length;

        const updatedSession = await candidateSubmitExam(
          session.candidate.access_code,
          exam.id,
          scored,
          {
            durationSeconds: elapsedRef.current,
            tabSwitches: finalTabSwitches,
            copyAttempts: copyAttemptsRef.current,
          },
          {
            overallScore: diagnostic.overallScore,
            recommendation: diagnostic.recommendation,
            integrityFlags: diagnostic.alerts,
            allExamsCompleted,
          }
        );

        if (forced) {
          setTerminatedSessionCache(updatedSession);
          setTerminatedByProctor(true);
          setShowStrikeWarningModal(false);
        } else {
          onSubmitted(updatedSession);
        }
      } catch (err) {
        submittedOnceRef.current = false;
        setSubmitError(err instanceof Error ? err.message : 'Error al enviar el examen.');
      } finally {
        setSubmitting(false);
      }
    },
    [exam, existingAttempt, onSubmitted, session]
  );

  // Register a screen/tab exit violation with strict 2-strike rule
  const registerLeaveViolation = useCallback(() => {
    if (showInstructions || submittedOnceRef.current || terminatedByProctor) return;
    const now = Date.now();
    // Grace period of 2s immediately after starting (e.g. fullscreen transition prompt)
    if (now - examStartedAtRef.current < 2000) return;
    // Debounce simultaneous blur + visibilitychange for the same switch
    if (now - lastViolationAtRef.current < VIOLATION_COOLDOWN_MS) return;

    lastViolationAtRef.current = now;
    const nextCount = tabSwitchesRef.current + 1;
    tabSwitchesRef.current = nextCount;
    setTabSwitches(nextCount);

    if (nextCount >= MAX_ALLOWED_LEAVES) {
      // 2ND STRIKE: Immediate automatic termination & submission
      setShowConfirmSubmit(false);
      setShowStrikeWarningModal(false);
      handleFinalSubmit({ forcedByProctor: true, overrideTabSwitches: nextCount });
    } else {
      // 1ST STRIKE: Blocking warning modal ("1 oportunidad más")
      setShowStrikeWarningModal(true);
      saveDraft(nextCount);
    }
  }, [showInstructions, terminatedByProctor, handleFinalSubmit, saveDraft]);

  // Timer tick
  useEffect(() => {
    if (showInstructions || terminatedByProctor) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        if (next >= totalSecondsAllowed && !submittedOnceRef.current) {
          handleFinalSubmit();
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [showInstructions, terminatedByProctor, totalSecondsAllowed, handleFinalSubmit]);

  // Auto-save every 20s
  useEffect(() => {
    if (showInstructions || terminatedByProctor) return;
    const interval = window.setInterval(() => {
      saveDraft();
    }, 20000);
    return () => window.clearInterval(interval);
  }, [showInstructions, terminatedByProctor, saveDraft]);

  // Strict Proctoring Listeners (Tab Switch, Window Blur, Mobile App Switch, Copy/Paste/Context/Shortcuts/Unload)
  useEffect(() => {
    if (showInstructions || terminatedByProctor) return;

    let blurTimer: number | null = null;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        registerLeaveViolation();
      }
    };

    const handleWindowBlur = () => {
      // Short check to confirm focus genuinely left the page (not an internal UI element)
      blurTimer = window.setTimeout(() => {
        if (!document.hasFocus() || document.hidden) {
          registerLeaveViolation();
        }
      }, 180);
    };

    const handlePageHide = () => {
      registerLeaveViolation();
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!submittedOnceRef.current) {
        e.preventDefault();
        e.returnValue = 'Si sales de la evaluación se registrará un abandono y puede darse por terminada.';
      }
    };

    const handleCopyOrCut = (e: ClipboardEvent) => {
      e.preventDefault();
      setCopyAttempts((prev) => prev + 1);
      flashCopyNotice('Copiar contenido del examen está bloqueado y queda registrado.');
    };

    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      setCopyAttempts((prev) => prev + 1);
      flashCopyNotice('Pegar texto externo está deshabilitado. Redacta tu respuesta directamente.');
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      if (
        (ctrlOrMeta && ['c', 'v', 'x', 'u', 'p', 's'].includes(key)) ||
        e.key === 'F12' ||
        (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c'].includes(key))
      ) {
        e.preventDefault();
        setCopyAttempts((prev) => prev + 1);
        flashCopyNotice('Atajos de copiado, pegado o inspección deshabilitados durante el examen.');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('copy', handleCopyOrCut);
    document.addEventListener('cut', handleCopyOrCut);
    document.addEventListener('paste', handlePaste);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('copy', handleCopyOrCut);
      document.removeEventListener('cut', handleCopyOrCut);
      document.removeEventListener('paste', handlePaste);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showInstructions, terminatedByProctor, registerLeaveViolation, flashCopyNotice]);

  const handleStartExamNow = () => {
    examStartedAtRef.current = Date.now();
    // Try fullscreen politely on desktop without blocking mobile browsers
    try {
      if (document.documentElement.requestFullscreen && window.innerWidth >= 1024) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch {
      // Ignore if unsupported
    }
    setShowInstructions(false);
  };

  const formatClock = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const currentQuestion = questions[currentIndex];
  const currentAnswer = currentQuestion ? answers[currentQuestion.id] : undefined;

  const updateAnswer = (qId: string, patch: Partial<ExamAnswerInput>) => {
    setAnswers((prev) => ({
      ...prev,
      [qId]: {
        ...prev[qId],
        ...patch,
        question_id: qId,
      },
    }));
  };

  const handleDiscSelection = (qId: string, trait: DiscTrait, kind: 'most' | 'least') => {
    setAnswers((prev) => {
      const existing = prev[qId] || { question_id: qId };
      let most = existing.disc_most_trait ?? null;
      let least = existing.disc_least_trait ?? null;

      if (kind === 'most') {
        most = most === trait ? null : trait;
        if (least === trait) least = null;
      } else {
        least = least === trait ? null : trait;
        if (most === trait) most = null;
      }

      return {
        ...prev,
        [qId]: {
          ...existing,
          question_id: qId,
          disc_most_trait: most,
          disc_least_trait: least,
        },
      };
    });
  };

  // ==================== SCREEN: AUTO-TERMINATED ON 2ND LEAVE ====================
  if (terminatedByProctor) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex items-center justify-center p-4">
        <div className="corp-card max-w-lg w-full rounded-md p-6 sm:p-9 text-center space-y-5">
          <div className="w-12 h-12 rounded-md bg-red-600 text-white flex items-center justify-center mx-auto">
            <AlertOctagon className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-red-700">
              Evaluación Cerrada Automáticamente
            </p>
            <h1 className="text-xl font-semibold text-black">
              Se detectó una segunda salida de la pantalla de examen
            </h1>
            <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">
              De acuerdo con las normas de integridad de la prueba <strong>{exam.short_title}</strong>, tras la
              advertencia previa se ha dado por finalizada automáticamente tu evaluación y se enviaron las{' '}
              <strong>{answeredCount}</strong> respuesta(s) registradas hasta ese momento al área de Recursos Humanos.
            </p>
          </div>

          <div className="rounded bg-zinc-50 border border-zinc-200 p-3.5 text-xs text-zinc-600 text-left space-y-1">
            <p>
              <strong>Módulo cerrado:</strong> {exam.short_title}
            </p>
            <p>
              <strong>Salidas de ventana registradas:</strong> {tabSwitches} / {MAX_ALLOWED_LEAVES}
            </p>
            <p>
              <strong>Estado:</strong> Registrado con alerta de supervisión en tu expediente.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (terminatedSessionCache) onSubmitted(terminatedSessionCache);
              else onExit();
            }}
            className="corp-btn-primary w-full rounded py-3 text-xs font-semibold uppercase tracking-wider"
          >
            Volver al Portal de Evaluaciones
          </button>
        </div>
      </div>
    );
  }

  // ==================== SCREEN: PRE-EXAM INSTRUCTIONS & ANTI-CHEAT NOTICE ====================
  if (showInstructions) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex items-center justify-center p-4">
        <div className="corp-card max-w-2xl w-full rounded-md p-6 sm:p-9">
          <div className="flex items-center justify-between pb-4 border-b border-zinc-200 mb-5">
            <img src={BRANDING.symbolLogoUrl} alt="Símbolo" className="h-8 w-8 object-contain" />
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-black"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver
            </button>
          </div>

          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
            Instrucciones Oficiales de Evaluación
          </p>
          <h1 className="mt-1.5 text-xl sm:text-2xl font-semibold tracking-tight text-black">
            {exam.title}
          </h1>
          <p className="mt-2 text-xs sm:text-sm text-zinc-600 leading-relaxed">{exam.description}</p>

          <div className="mt-5 grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="rounded bg-zinc-50 border border-zinc-200 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">Duración</p>
              <p className="mt-1 text-sm sm:text-base font-semibold text-black tabular-nums">
                {exam.duration_minutes} min
              </p>
            </div>
            <div className="rounded bg-zinc-50 border border-zinc-200 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">Preguntas</p>
              <p className="mt-1 text-sm sm:text-base font-semibold text-black tabular-nums">
                {questions.length} ítems
              </p>
            </div>
            <div className="rounded bg-zinc-50 border border-zinc-200 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">Supervisión</p>
              <p className="mt-1 text-sm sm:text-base font-semibold text-black">Estricta</p>
            </div>
          </div>

          <div className="mt-5 rounded bg-zinc-50 border border-zinc-200 p-4 text-xs sm:text-sm text-zinc-700 leading-relaxed flex items-start gap-3">
            <Info className="w-4 h-4 text-black shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-black mb-1">Cómo responder:</p>
              <p>{exam.instructions}</p>
            </div>
          </div>

          {/* Strict Anti-AI / Anti-Tab-Switch Warning Box */}
          <div className="mt-3 rounded border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-red-950">
              <Lock className="w-4 h-4 shrink-0 text-red-700" />
              <span>Regla estricta anti-abandono y uso de IA</span>
            </div>
            <p className="leading-relaxed">
              No está permitido cambiar de pestaña, minimizar el navegador, abrir otra aplicación ni copiar/pegar
              respuestas externas durante la evaluación.
            </p>
            <ul className="list-disc pl-5 space-y-0.5 font-medium">
              <li>
                <strong>1.ª salida de pantalla:</strong> recibirás una alerta formal indicándote que te queda{' '}
                <strong>una sola oportunidad</strong>.
              </li>
              <li>
                <strong>2.ª salida de pantalla:</strong> el examen se dará por{' '}
                <strong>terminado y enviado automáticamente</strong> con alerta a Recursos Humanos.
              </li>
            </ul>
          </div>

          <div className="mt-7 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={onExit}
              className="corp-btn-secondary w-full sm:w-auto rounded px-5 py-2.5 text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleStartExamNow}
              className="corp-btn-primary w-full sm:w-auto rounded px-7 py-3 sm:py-2.5 text-xs font-semibold uppercase tracking-wider"
            >
              Acepto las reglas — Iniciar Examen
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== ACTIVE MOBILE-FRIENDLY PROCTORED EXAM ====================
  const wordsCount = (currentAnswer?.text_answer || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex flex-col select-none">
      {/* Compact Sticky Header optimized for both Mobile & Desktop */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white">
        <div className="max-w-4xl mx-auto px-3.5 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src={BRANDING.symbolLogoUrl} alt="Símbolo" className="h-7 w-7 object-contain shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-black truncate">{exam.short_title}</p>
              <p className="text-[11px] text-zinc-500 tabular-nums">
                Pregunta {currentIndex + 1}/{questions.length} · {answeredCount} resp.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <div className="hidden md:flex items-center gap-1 text-[11px] text-zinc-400">
              {saving ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin text-black" />
                  <span>Guardando</span>
                </>
              ) : lastSavedAt ? (
                <>
                  <Save className="w-3 h-3" />
                  <span>{lastSavedAt}</span>
                </>
              ) : null}
            </div>

            {/* Live Strike Indicator */}
            <div
              title="Control de permanencia en pantalla"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] sm:text-[11px] font-semibold border tabular-nums ${
                tabSwitches > 0
                  ? 'bg-red-50 border-red-300 text-red-800'
                  : 'bg-zinc-50 border-zinc-200 text-zinc-600'
              }`}
            >
              <ShieldAlert className="w-3 h-3" />
              <span>
                {tabSwitches > 0 ? 'Última oport.' : 'Activa'}
              </span>
            </div>

            {/* Countdown Clock */}
            <div
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-mono font-semibold border tabular-nums ${
                isTimeCritical
                  ? 'bg-red-600 border-red-600 text-white'
                  : isTimeWarning
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-black border-black text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {formatClock(remainingSeconds)}
            </div>
          </div>
        </div>

        {/* Thin Black Progress Track */}
        <div className="w-full h-1 bg-zinc-100">
          <div
            className="h-full bg-black transition-all duration-300"
            style={{ width: `${questions.length ? ((currentIndex + 1) / questions.length) * 100 : 0}%` }}
          />
        </div>
      </header>

      {/* Inline Anti-Copy / Anti-Paste Notice */}
      {copyBlockedNotice && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2 text-xs text-red-900 text-center font-medium">
          {copyBlockedNotice}
        </div>
      )}

      {/* Main Question Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-6 py-4 sm:py-7 pb-24 sm:pb-8 flex flex-col justify-between gap-5">
        {currentQuestion && (
          <div className="corp-card rounded-md p-4 sm:p-8">
            <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center justify-center rounded bg-black text-white px-2.5 py-1 text-[11px] font-semibold tabular-nums shrink-0">
                  P{currentIndex + 1} / {questions.length}
                </span>
                <span className="text-[11px] text-zinc-500 truncate">
                  {currentQuestion.question_type === 'disc_choice'
                    ? 'Elige MÁS y MENOS'
                    : currentQuestion.question_type === 'open_text'
                    ? currentQuestion.dimension || 'Caso Práctico'
                    : exam.short_title}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  setFlagged((prev) => ({ ...prev, [currentQuestion.id]: !prev[currentQuestion.id] }))
                }
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium border shrink-0 transition ${
                  flagged[currentQuestion.id]
                    ? 'bg-black border-black text-white'
                    : 'bg-white border-zinc-200 text-zinc-600 hover:border-zinc-500'
                }`}
              >
                <Flag className="w-3 h-3" />
                <span className="hidden sm:inline">
                  {flagged[currentQuestion.id] ? 'Marcada' : 'Revisar luego'}
                </span>
              </button>
            </div>

            {currentQuestion.context && (
              <div className="mb-4 rounded bg-zinc-50 border border-zinc-200 p-3.5 text-xs sm:text-sm text-zinc-800 whitespace-pre-line leading-relaxed">
                {currentQuestion.context}
              </div>
            )}

            <h2 className="text-[15px] sm:text-lg font-medium text-black whitespace-pre-line leading-relaxed">
              {currentQuestion.prompt}
            </h2>

            {/* LIKERT (Mobile stacked full-width touch buttons, Desktop 5-col) */}
            {currentQuestion.question_type === 'likert' && (
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                {LIKERT_SCALE.map((item) => {
                  const selected = currentAnswer?.likert_value === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() =>
                        updateAnswer(currentQuestion.id, {
                          likert_value: item.value,
                          selected_option_id: String(item.value),
                        })
                      }
                      className={`rounded-md p-3.5 sm:p-4 border text-left sm:text-center flex sm:flex-col items-center gap-3 sm:gap-2 min-h-[52px] transition active:scale-[0.99] ${
                        selected
                          ? 'bg-black border-black text-white'
                          : 'bg-white border-zinc-200 text-zinc-800 hover:border-zinc-500'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs font-bold border shrink-0 ${
                          selected
                            ? 'bg-white text-black border-white'
                            : 'bg-zinc-100 text-zinc-800 border-zinc-200'
                        }`}
                      >
                        {item.short}
                      </span>
                      <span className="text-xs sm:text-[11px] leading-snug font-medium">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* DISC MOST / LEAST (Mobile 2-col thumb buttons below statement) */}
            {currentQuestion.question_type === 'disc_choice' && (
              <div className="mt-5 space-y-2.5">
                <p className="text-xs text-zinc-500 mb-2">
                  Toca <strong className="text-black">MÁS</strong> en la opción que mejor te describe y{' '}
                  <strong className="text-black">MENOS</strong> en una opción distinta que menos te describe:
                </p>

                {currentQuestion.options.map((opt) => {
                  const trait = opt.trait as DiscTrait;
                  const isMost = currentAnswer?.disc_most_trait === trait;
                  const isLeast = currentAnswer?.disc_least_trait === trait;

                  return (
                    <div
                      key={opt.id}
                      className={`rounded-md p-3.5 sm:p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                        isMost
                          ? 'bg-black text-white border-black'
                          : isLeast
                          ? 'bg-zinc-100 border-zinc-400 text-zinc-900'
                          : 'bg-white border-zinc-200 text-zinc-800'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`w-6 h-6 rounded flex items-center justify-center text-xs font-semibold border shrink-0 mt-0.5 ${
                            isMost
                              ? 'bg-white text-black border-white'
                              : 'bg-zinc-100 text-zinc-700 border-zinc-200'
                          }`}
                        >
                          {opt.label}
                        </span>
                        <span className="text-sm leading-snug">{opt.text}</span>
                      </div>

                      <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() => handleDiscSelection(currentQuestion.id, trait, 'most')}
                          className={`rounded py-2 sm:py-1.5 px-3.5 text-xs font-semibold border transition ${
                            isMost
                              ? 'bg-white text-black border-white'
                              : 'bg-white text-zinc-800 border-zinc-300 hover:border-black'
                          }`}
                        >
                          {isMost ? '✓ MÁS' : 'MÁS'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDiscSelection(currentQuestion.id, trait, 'least')}
                          className={`rounded py-2 sm:py-1.5 px-3.5 text-xs font-semibold border transition ${
                            isLeast
                              ? 'bg-zinc-800 text-white border-zinc-800'
                              : isMost
                              ? 'bg-zinc-800 text-zinc-300 border-zinc-700 hover:text-white'
                              : 'bg-white text-zinc-800 border-zinc-300 hover:border-black'
                          }`}
                        >
                          {isLeast ? '✓ MENOS' : 'MENOS'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* MULTIPLE CHOICE & SITUATIONAL */}
            {(currentQuestion.question_type === 'multiple_choice' ||
              currentQuestion.question_type === 'situational') && (
              <div className="mt-5 space-y-2.5">
                {currentQuestion.options.map((opt) => {
                  const selected = currentAnswer?.selected_option_id === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateAnswer(currentQuestion.id, { selected_option_id: opt.id })}
                      className={`w-full text-left rounded-md p-3.5 sm:p-4 border flex items-start gap-3 min-h-[54px] transition active:scale-[0.995] ${
                        selected
                          ? 'bg-black border-black text-white'
                          : 'bg-white border-zinc-200 text-zinc-800 hover:border-zinc-500'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded flex items-center justify-center text-xs font-semibold border shrink-0 mt-0.5 ${
                          selected
                            ? 'bg-white text-black border-white'
                            : 'bg-zinc-100 text-zinc-700 border-zinc-200'
                        }`}
                      >
                        {selected ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : opt.label}
                      </span>
                      <span className="text-sm leading-relaxed">{opt.text}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* OPEN TEXT (Editable textarea, paste blocked via event) */}
            {currentQuestion.question_type === 'open_text' && (
              <div className="mt-5 space-y-2.5 select-text">
                <textarea
                  rows={7}
                  value={currentAnswer?.text_answer || ''}
                  onChange={(e) => updateAnswer(currentQuestion.id, { text_answer: e.target.value })}
                  onPaste={(e) => {
                    e.preventDefault();
                    setCopyAttempts((prev) => prev + 1);
                    flashCopyNotice('El pegado de texto está bloqueado. Redacta tu respuesta directamente.');
                  }}
                  placeholder="Redacta aquí tu respuesta profesional completa..."
                  className="corp-input w-full rounded-md p-3.5 text-base sm:text-sm leading-relaxed resize-y"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                  <span>
                    Palabras:{' '}
                    <strong className="text-black tabular-nums">{wordsCount}</strong> (mínimo recomendado:{' '}
                    {currentQuestion.rubric?.min_words || 25})
                  </span>
                  <span>Pegado bloqueado · Redacción propia</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Desktop Navigation + Collapsible Question Map on Mobile */}
        <div className="space-y-3">
          {/* Desktop Prev / Next */}
          <div className="hidden sm:flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              className="corp-btn-secondary inline-flex items-center gap-2 rounded px-5 py-2.5 text-xs font-medium disabled:opacity-40"
            >
              <ArrowLeft className="w-4 h-4" />
              Anterior
            </button>

            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                className="corp-btn-primary inline-flex items-center gap-2 rounded px-6 py-2.5 text-xs font-semibold"
              >
                Siguiente
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowConfirmSubmit(true)}
                className="corp-btn-primary inline-flex items-center gap-2 rounded px-7 py-2.5 text-xs font-semibold uppercase tracking-wider"
              >
                <Send className="w-3.5 h-3.5" />
                Finalizar y Enviar
              </button>
            )}
          </div>

          {/* Question Map (always open on desktop, collapsible toggle on mobile) */}
          <div className="corp-card rounded-md p-3.5 sm:p-4">
            <div className="flex items-center justify-between text-xs text-zinc-600">
              <button
                type="button"
                onClick={() => setMobileMapOpen((v) => !v)}
                className="sm:pointer-events-none inline-flex items-center gap-1.5 font-semibold text-zinc-900"
              >
                <span>Mapa de preguntas ({answeredCount}/{questions.length})</span>
                <span className="sm:hidden">
                  {mobileMapOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowConfirmSubmit(true)}
                className="text-black hover:underline font-semibold text-xs"
              >
                Entregar examen
              </button>
            </div>

            <div className={`${mobileMapOpen ? 'flex' : 'hidden sm:flex'} flex-wrap gap-1.5 mt-3`}>
              {questions.map((q, idx) => {
                const answered = isQuestionAnswered(q, answers[q.id]);
                const isCurrent = idx === currentIndex;
                const isFlagged = flagged[q.id];
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIndex(idx);
                      setMobileMapOpen(false);
                    }}
                    className={`relative w-8 h-8 rounded text-xs font-semibold transition border tabular-nums ${
                      isCurrent
                        ? 'bg-black text-white border-black'
                        : answered
                        ? 'bg-zinc-200 text-black border-zinc-300'
                        : 'bg-white text-zinc-500 border-zinc-200'
                    }`}
                  >
                    {idx + 1}
                    {isFlagged && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-500 border border-white" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </main>

      {/* Fixed Thumb-Friendly Mobile Bottom Navigation Bar */}
      <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-zinc-200 px-3.5 py-2.5 flex items-center gap-2.5 shadow-[0_-2px_10px_rgba(0,0,0,0.04)]">
        <button
          type="button"
          disabled={currentIndex === 0}
          onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
          className="corp-btn-secondary flex-1 rounded py-3 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          <ArrowLeft className="w-4 h-4" />
          Anterior
        </button>

        {currentIndex < questions.length - 1 ? (
          <button
            type="button"
            onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
            className="corp-btn-primary flex-1 rounded py-3 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            Siguiente
            <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowConfirmSubmit(true)}
            className="corp-btn-primary flex-1 rounded py-3 text-xs font-semibold flex items-center justify-center gap-1.5 uppercase tracking-wider"
          >
            <Send className="w-3.5 h-3.5" />
            Enviar
          </button>
        )}
      </div>

      {/* ==================== STRIKE 1 BLOCKING WARNING MODAL ==================== */}
      {showStrikeWarningModal && !terminatedByProctor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="corp-card max-w-md w-full rounded-md p-6 border-2 border-red-600 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded bg-red-600 text-white flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-red-700">
                  Alerta de Seguridad · Advertencia 1 de 2
                </p>
                <h3 className="text-base font-bold text-black mt-0.5">
                  Tienes UNA (1) última oportunidad
                </h3>
              </div>
            </div>

            <div className="rounded bg-red-50 border border-red-200 p-3.5 text-xs text-red-950 leading-relaxed space-y-2">
              <p>
                El sistema detectó que <strong>saliste de la página o cambiaste de aplicación</strong> durante la
                evaluación. No está permitido buscar respuestas en internet ni utilizar herramientas de inteligencia
                artificial.
              </p>
              <p className="font-semibold">
                Si vuelves a salir de esta pantalla una vez más, el examen se dará por terminado y enviado
                automáticamente en ese instante.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowStrikeWarningModal(false)}
              className="corp-btn-primary w-full rounded py-3 text-xs font-semibold uppercase tracking-wider"
            >
              Entendido — Continuar Examen (Última Oportunidad)
            </button>
          </div>
        </div>
      )}

      {/* ==================== CONFIRM MANUAL SUBMIT MODAL ==================== */}
      {showConfirmSubmit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="corp-card max-w-md w-full rounded-md p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-9 h-9 rounded bg-black text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-black">¿Confirmar entrega de evaluación?</h3>
                <p className="text-xs text-zinc-500">{exam.short_title}</p>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">
              Has respondido <strong className="text-black">{answeredCount}</strong> de{' '}
              <strong className="text-black">{questions.length}</strong> preguntas. Una vez enviada no podrá
              modificarse.
            </p>

            {answeredCount < questions.length && (
              <div className="mt-4 rounded bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  Aún tienes <strong>{questions.length - answeredCount}</strong> pregunta(s) sin responder.
                </span>
              </div>
            )}

            {submitError && (
              <div className="mt-4 rounded bg-red-50 border border-red-200 p-3 text-xs text-red-800">
                {submitError}
              </div>
            )}

            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowConfirmSubmit(false)}
                className="corp-btn-secondary w-full sm:w-auto rounded px-4 py-2.5 sm:py-2 text-xs font-medium"
              >
                Seguir revisando
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleFinalSubmit()}
                className="corp-btn-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded px-5 py-2.5 sm:py-2 text-xs font-semibold disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Enviando...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Confirmar y Enviar
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
