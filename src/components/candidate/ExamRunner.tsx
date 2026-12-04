import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Flag,
  Info,
  Loader2,
  Lock,
  Save,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { BRANDING } from '../../config/branding';
import {
  analyzeVideoFrame,
  captureCompactSnapshot,
  initVisionAI,
  type CameraAnalysisFrame,
  type ExamProctoringSummary,
  type ProctoringSnapshot,
} from '../../lib/cameraProctor';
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

const MAX_ALLOWED_STRIKES = 2; // 1.ª falta = alerta última oportunidad; 2.ª falta = cierre automático
const VIOLATION_COOLDOWN_MS = 2500;
const MAX_SNAPSHOTS_PER_EXAM = 6;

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

  // Camera Proctoring State
  const [cameraState, setCameraState] = useState<'idle' | 'requesting' | 'active' | 'denied' | 'unsupported'>('idle');
  const [visionReady, setVisionReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraLockActive, setCameraLockActive] = useState(false);
  const [cameraReconnectCountdown, setCameraReconnectCountdown] = useState(20);
  const [liveFrame, setLiveFrame] = useState<CameraAnalysisFrame>({
    status: 'camera_off',
    aiActive: false,
    faceCount: 0,
    phoneDetected: false,
    phoneConfidence: 0,
    brightness: 0,
    message: 'Requisito obligatorio: activa tu cámara frontal para poder rendir el examen.',
  });
  const [focusPct, setFocusPct] = useState<number>(100);
  const [focusAlertBanner, setFocusAlertBanner] = useState<string | null>(null);

  // Strict Anti-Cheat Modals & Feedback
  const [strikeModalReason, setStrikeModalReason] = useState<string | null>(null);
  const [terminatedByProctor, setTerminatedByProctor] = useState(false);
  const [terminatedReasonText, setTerminatedReasonText] = useState<string>('');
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

  // Refs for timers, camera stream, and proctoring telemetry
  const answersRef = useRef(answers);
  const elapsedRef = useRef(elapsedSeconds);
  const tabSwitchesRef = useRef(tabSwitches);
  const copyAttemptsRef = useRef(copyAttempts);
  const submittedOnceRef = useRef(false);
  const lastViolationAtRef = useRef(0);
  const examStartedAtRef = useRef(0);

  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const totalChecksRef = useRef(0);
  const focusedChecksRef = useRef(0);
  const consecutiveBadFramesRef = useRef(0);
  const consecutivePhoneFramesRef = useRef(0);
  const faceAbsentEventsRef = useRef(0);
  const phoneDetectedEventsRef = useRef(0);
  const multipleFacesEventsRef = useRef(0);
  const cameraBlockedEventsRef = useRef(0);
  const snapshotsRef = useRef<ProctoringSnapshot[]>([]);
  const lastPeriodicSnapAtRef = useRef(0);
  const lastHighlightBoxRef = useRef<CameraAnalysisFrame['highlightBox']>(undefined);

  answersRef.current = answers;
  elapsedRef.current = elapsedSeconds;
  tabSwitchesRef.current = tabSwitches;
  copyAttemptsRef.current = copyAttempts;

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  // Preload real Vision AI models (BlazeFace + EfficientDet Cell Phone Detector) immediately
  useEffect(() => {
    let active = true;
    initVisionAI().then((st) => {
      if (active) setVisionReady(st.ready);
    });
    return () => {
      active = false;
    };
  }, []);

  // Ensure camera always turns off on unmount
  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  const hasLiveCameraTrack = useCallback((): boolean => {
    const stream = streamRef.current;
    if (!stream || !stream.active) return false;
    const track = stream.getVideoTracks()[0];
    return Boolean(track && track.readyState === 'live' && track.enabled && !track.muted);
  }, []);

  // Detect pre-existing browser camera permission state on mount & live revocation
  useEffect(() => {
    let permStatus: PermissionStatus | null = null;
    const checkPermission = async () => {
      try {
        if (navigator.permissions && navigator.permissions.query) {
          permStatus = await navigator.permissions.query({
            name: 'camera' as PermissionName,
          });
          if (permStatus.state === 'denied') {
            setCameraState('denied');
            setCameraError(
              'El permiso de cámara está bloqueado en tu navegador. No podrás iniciar ni rendir el examen hasta permitir el acceso a la cámara.'
            );
          }
          permStatus.onchange = () => {
            if (permStatus && permStatus.state === 'denied') {
              stopCameraStream();
              setCameraState('denied');
              setCameraError(
                'Se revocó el permiso de cámara. No puedes continuar el examen sin la cámara activa.'
              );
            }
          };
        }
      } catch {
        // Safari/Firefox may not support permissions.query('camera')
      }
    };
    checkPermission();
    return () => {
      if (permStatus) permStatus.onchange = null;
    };
  }, [stopCameraStream]);

  // Attach active MediaStream whenever the <video> node mounts/changes (instructions vs active exam)
  useEffect(() => {
    if (cameraState === 'active' && streamRef.current && videoRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
      videoRef.current.play().catch(() => {});
    }
  }, [cameraState, showInstructions, terminatedByProctor, cameraLockActive]);

  const recordSnapshot = useCallback(
    (
      reason: ProctoringSnapshot['reason'],
      note?: string,
      highlightBox?: CameraAnalysisFrame['highlightBox']
    ) => {
      if (snapshotsRef.current.length >= MAX_SNAPSHOTS_PER_EXAM) return;
      if (!videoRef.current) return;
      const snap = captureCompactSnapshot(
        videoRef.current,
        reason,
        note,
        highlightBox ?? lastHighlightBoxRef.current
      );
      if (snap) {
        snapshotsRef.current = [...snapshotsRef.current, snap];
      }
    },
    []
  );

  const requestCameraAccess = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('unsupported');
      setCameraError(
        'Tu navegador no permite acceso a la cámara (recuerda abrir la evaluación en HTTPS o localhost con Chrome/Safari actualizado).'
      );
      return;
    }

    setCameraState('requesting');
    try {
      stopCameraStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });

      streamRef.current = stream;
      setCameraState('active');
      setCameraLockActive(false);
      setCameraReconnectCountdown(20);

      // Attach immediately if video node already mounted
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      setCameraState('denied');
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Permiso de cámara denegado. Es obligatorio otorgar acceso a la cámara para poder rendir el examen. Habilítalo desde el ícono de candado/cámara en tu navegador y vuelve a intentar.'
        );
      } else if (name === 'NotFoundError') {
        setCameraError(
          'No se detectó ninguna cámara disponible en este dispositivo. Debes utilizar un equipo o celular con cámara funcional para rendir el examen.'
        );
      } else {
        setCameraError('No se pudo encender la cámara. Cierra otras aplicaciones que la estén usando e inténtalo de nuevo.');
      }
    }
  };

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
        // Silent retry
      } finally {
        setSaving(false);
      }
    },
    [exam.id, session.candidate.access_code, showInstructions]
  );

  const handleFinalSubmit = useCallback(
    async (options?: {
      forcedByProctor?: boolean;
      forcedReason?: string;
      overrideTabSwitches?: number;
    }) => {
      if (submittedOnceRef.current) return;
      submittedOnceRef.current = true;
      setSubmitting(true);
      setSubmitError(null);

      const finalTabSwitches = options?.overrideTabSwitches ?? tabSwitchesRef.current;
      const forced = Boolean(options?.forcedByProctor);
      const forcedReason =
        options?.forcedReason ||
        'Abandono reiterado de la pantalla de examen (posible consulta externa o uso de IA).';

      // Capture last evidence frame before turning off webcam
      if (forced) {
        recordSnapshot('alerta_salida', forcedReason);
      }
      stopCameraStream();

      try {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      } catch {
        // Ignore
      }

      try {
        const answerList = Object.values(answersRef.current);
        const scored = evaluateExamAttempt(exam, answerList);

        const totalChecks = totalChecksRef.current;
        const focusedChecks = focusedChecksRef.current;
        const computedFocusPct =
          totalChecks > 0 ? Math.round((focusedChecks / totalChecks) * 100) : 100;

        const proctoringSummary: ExamProctoringSummary = {
          camera_enabled: true,
          ai_vision_active: visionReady,
          focus_percentage: computedFocusPct,
          total_checks: totalChecks,
          focused_checks: focusedChecks,
          face_absent_events: faceAbsentEventsRef.current,
          phone_detected_events: phoneDetectedEventsRef.current,
          multiple_faces_events: multipleFacesEventsRef.current,
          camera_blocked_events: cameraBlockedEventsRef.current,
          terminated_reason: forced ? forcedReason : null,
          snapshots: snapshotsRef.current,
        };

        scored.interpretation.proctoring = proctoringSummary;

        if (forced) {
          const proctorFlag = `Examen "${exam.short_title}" finalizado automáticamente: ${forcedReason}`;
          scored.interpretation.red_flags = [
            proctorFlag,
            ...(scored.interpretation.red_flags || []),
          ];
          scored.interpretation.risks = [
            proctorFlag,
            ...(scored.interpretation.risks || []),
          ];
          scored.interpretation.summary = `[CIERRE AUTOMÁTICO DE SUPERVISIÓN] ${scored.interpretation.summary}`;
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
          setTerminatedReasonText(forcedReason);
          setTerminatedByProctor(true);
          setStrikeModalReason(null);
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
    [exam, existingAttempt, onSubmitted, recordSnapshot, session, stopCameraStream]
  );

  // Unified 2-Strike Violation Handler (Tab switch, Camera off, or Prolonged Absence/Obstruction)
  const registerStrikeViolation = useCallback(
    (reason: string, snapshotReason: ProctoringSnapshot['reason'] = 'alerta_salida') => {
      if (showInstructions || submittedOnceRef.current || terminatedByProctor) return;
      const now = Date.now();
      if (now - examStartedAtRef.current < 2500) return;
      if (now - lastViolationAtRef.current < VIOLATION_COOLDOWN_MS) return;

      lastViolationAtRef.current = now;
      const nextCount = tabSwitchesRef.current + 1;
      tabSwitchesRef.current = nextCount;
      setTabSwitches(nextCount);

      recordSnapshot(snapshotReason, reason);

      if (nextCount >= MAX_ALLOWED_STRIKES) {
        setShowConfirmSubmit(false);
        setStrikeModalReason(null);
        handleFinalSubmit({
          forcedByProctor: true,
          forcedReason: reason,
          overrideTabSwitches: nextCount,
        });
      } else {
        setStrikeModalReason(reason);
        saveDraft(nextCount);
      }
    },
    [showInstructions, terminatedByProctor, recordSnapshot, handleFinalSubmit, saveDraft]
  );

  // Monitor webcam stream ended/muted + continuous live-track enforcement during active exam
  useEffect(() => {
    if (showInstructions || terminatedByProctor || submittedOnceRef.current) return;

    const triggerCameraLost = () => {
      if (submittedOnceRef.current || terminatedByProctor) return;
      setCameraState('denied');
      setCameraLockActive(true);
      setCameraReconnectCountdown(20);
      cameraBlockedEventsRef.current += 1;
      registerStrikeViolation(
        'La cámara fue apagada, desconectada o perdió el permiso durante la evaluación.',
        'camara_tapada'
      );
    };

    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.addEventListener('ended', triggerCameraLost);
      videoTrack.addEventListener('mute', triggerCameraLost);
    }

    // Heartbeat guard: ensures exam content can NEVER remain unlocked without a live track
    const guardTimer = window.setInterval(() => {
      if (submittedOnceRef.current || terminatedByProctor) return;
      if (!hasLiveCameraTrack()) {
        if (!cameraLockActive) {
          triggerCameraLost();
        }
      } else if (cameraLockActive) {
        setCameraLockActive(false);
        setCameraReconnectCountdown(20);
      }
    }, 1000);

    return () => {
      window.clearInterval(guardTimer);
      if (videoTrack) {
        videoTrack.removeEventListener('ended', triggerCameraLost);
        videoTrack.removeEventListener('mute', triggerCameraLost);
      }
    };
  }, [
    cameraState,
    cameraLockActive,
    showInstructions,
    terminatedByProctor,
    hasLiveCameraTrack,
    registerStrikeViolation,
  ]);

  // 20-second hard countdown when camera is turned off mid-exam: if not restored, auto-terminate!
  useEffect(() => {
    if (!cameraLockActive || showInstructions || terminatedByProctor || submittedOnceRef.current) return;

    const timer = window.setInterval(() => {
      setCameraReconnectCountdown((prev) => {
        if (prev <= 1) {
          handleFinalSubmit({
            forcedByProctor: true,
            forcedReason: 'La cámara permaneció desactivada sin restablecerse durante el tiempo límite.',
            overrideTabSwitches: Math.max(MAX_ALLOWED_STRIKES, tabSwitchesRef.current),
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [cameraLockActive, showInstructions, terminatedByProctor, handleFinalSubmit]);

  // Real-time AI Camera Vision Loop (Face Occlusion + Cell Phone + Gaze Deviation every 750ms)
  useEffect(() => {
    if (cameraState !== 'active' || terminatedByProctor) return;
    if (!scratchCanvasRef.current) {
      scratchCanvasRef.current = document.createElement('canvas');
    }

    let runningFrame = false;
    const intervalMs = 750;

    const timer = window.setInterval(async () => {
      if (runningFrame || !videoRef.current || !scratchCanvasRef.current || submittedOnceRef.current) return;
      runningFrame = true;

      try {
        const analysis = await analyzeVideoFrame(videoRef.current, scratchCanvasRef.current);
        lastHighlightBoxRef.current = analysis.highlightBox;
        setLiveFrame(analysis);
        if (analysis.aiActive && !visionReady) {
          setVisionReady(true);
        }

        if (showInstructions) return;

        // Active exam telemetry & strict focus / phone / face-occlusion enforcement
        totalChecksRef.current += 1;

        if (analysis.status === 'focused') {
          focusedChecksRef.current += 1;
          consecutiveBadFramesRef.current = 0;
          consecutivePhoneFramesRef.current = 0;
          setFocusAlertBanner(null);

          const now = Date.now();
          if (
            now - lastPeriodicSnapAtRef.current > 120000 &&
            snapshotsRef.current.filter((s) => s.reason === 'periodica').length < 2
          ) {
            lastPeriodicSnapAtRef.current = now;
            recordSnapshot('periodica', 'Verificación periódica de identidad y enfoque', undefined);
          }
        } else if (analysis.status === 'phone_detected') {
          // HIGHEST PRIORITY: Cell phone detected in front of camera!
          consecutivePhoneFramesRef.current += 1;
          setFocusAlertBanner(analysis.message);

          if (consecutivePhoneFramesRef.current >= 2) {
            consecutivePhoneFramesRef.current = 0;
            consecutiveBadFramesRef.current = 0;
            phoneDetectedEventsRef.current += 1;
            registerStrikeViolation(
              `Se detectó un teléfono celular frente a la cámara (${analysis.phoneConfidence}% de certeza). No está permitido tomar fotos ni usar celular durante la evaluación.`,
              'celular_detectado'
            );
          }
        } else {
          consecutivePhoneFramesRef.current = 0;
          consecutiveBadFramesRef.current += 1;
          const streak = consecutiveBadFramesRef.current;

          // Immediate visible banner after ~1.5s (2 frames) so the candidate sees instant response
          if (streak >= 2) {
            setFocusAlertBanner(analysis.message);
          }

          // Evidence capture at ~3s (4 frames)
          if (streak === 4) {
            if (analysis.status === 'camera_blocked') {
              cameraBlockedEventsRef.current += 1;
              recordSnapshot('camara_tapada', analysis.message, analysis.highlightBox);
            } else if (analysis.status === 'multiple_faces') {
              multipleFacesEventsRef.current += 1;
              recordSnapshot('multiples_rostros', analysis.message, analysis.highlightBox);
            } else if (analysis.status === 'face_covered') {
              faceAbsentEventsRef.current += 1;
              recordSnapshot('rostro_cubierto', analysis.message, analysis.highlightBox);
            } else {
              faceAbsentEventsRef.current += 1;
              recordSnapshot('alerta_enfoque', analysis.message, analysis.highlightBox);
            }
          }

          // Formal Security Strike at ~5.2s (7 consecutive frames) for covered face/blocked lens/multiple faces
          // or ~6s (8 frames) for looking away
          const strikeThreshold = analysis.status === 'looking_away' ? 8 : 7;
          if (streak >= strikeThreshold) {
            consecutiveBadFramesRef.current = 0;
            if (analysis.status === 'camera_blocked') {
              registerStrikeViolation(
                'Se mantuvo la cámara tapada o sin imagen durante la evaluación.',
                'camara_tapada'
              );
            } else if (analysis.status === 'multiple_faces') {
              registerStrikeViolation(
                'Se detectó más de una persona frente a la cámara durante la evaluación.',
                'multiples_rostros'
              );
            } else if (analysis.status === 'face_covered') {
              registerStrikeViolation(
                'Se detectó el rostro cubierto u obstruido con un objeto, mano o celular frente a la cámara.',
                'rostro_cubierto'
              );
            } else {
              registerStrikeViolation(
                'Ausencia o desvío sostenido del rostro frente a la cámara (posible consulta a otro dispositivo).',
                'alerta_enfoque'
              );
            }
          }
        }

        if (totalChecksRef.current > 0) {
          setFocusPct(Math.round((focusedChecksRef.current / totalChecksRef.current) * 100));
        }
      } finally {
        runningFrame = false;
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [cameraState, showInstructions, terminatedByProctor, visionReady, recordSnapshot, registerStrikeViolation]);

  // Countdown timer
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

  // Strict Anti-Tab-Switch & Anti-Copy/Paste Listeners
  useEffect(() => {
    if (showInstructions || terminatedByProctor) return;

    let blurTimer: number | null = null;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        registerStrikeViolation(
          'Saliste de la pestaña o cambiaste de aplicación durante la evaluación.',
          'alerta_salida'
        );
      }
    };

    const handleWindowBlur = () => {
      blurTimer = window.setTimeout(() => {
        if (!document.hasFocus() || document.hidden) {
          registerStrikeViolation(
            'Cambiaste de ventana o saliste de la pantalla de evaluación.',
            'alerta_salida'
          );
        }
      }, 180);
    };

    const handlePageHide = () => {
      registerStrikeViolation('Se abandonó la página de evaluación.', 'alerta_salida');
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
  }, [showInstructions, terminatedByProctor, registerStrikeViolation, flashCopyNotice]);

  const handleStartExamNow = () => {
    // Hard server-grade client check: refuse starting without an actually live video track & focused face
    if (!hasLiveCameraTrack() || cameraState !== 'active' || liveFrame.status !== 'focused') {
      setCameraError(
        'No puedes iniciar el examen sin conceder permiso a la cámara y mantener tu rostro enfocado en pantalla.'
      );
      return;
    }

    examStartedAtRef.current = Date.now();
    lastPeriodicSnapAtRef.current = Date.now();
    // Capture initial identity verification photo
    recordSnapshot('inicio', 'Verificación inicial de identidad al comenzar la prueba');
    try {
      if (document.documentElement.requestFullscreen && window.innerWidth >= 1024) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch {
      // Ignore
    }
    setShowInstructions(false);
  };

  const handleCancelFromInstructions = () => {
    stopCameraStream();
    onExit();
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

  // ==================== SCREEN: AUTO-TERMINATED ON 2ND VIOLATION ====================
  if (terminatedByProctor) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex items-center justify-center p-4">
        <div className="corp-card max-w-lg w-full rounded-md p-6 sm:p-9 text-center space-y-5">
          <div className="w-12 h-12 rounded-md bg-red-600 text-white flex items-center justify-center mx-auto">
            <AlertOctagon className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-red-700">
              Evaluación Finalizada Automáticamente
            </p>
            <h1 className="text-xl font-semibold text-black">
              Se detectó una segunda falta de supervisión
            </h1>
            <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">
              <strong>Motivo:</strong> {terminatedReasonText}
            </p>
            <p className="text-xs text-zinc-600 leading-relaxed">
              Conforme a las políticas de integridad de <strong>{exam.short_title}</strong>, tu examen se dio por
              terminado y se enviaron las <strong>{answeredCount}</strong> respuesta(s) registradas junto con el
              registro de supervisión a Recursos Humanos.
            </p>
          </div>

          <div className="rounded bg-zinc-50 border border-zinc-200 p-3.5 text-xs text-zinc-600 text-left space-y-1">
            <p>
              <strong>Módulo cerrado:</strong> {exam.short_title}
            </p>
            <p>
              <strong>Nivel de enfoque en cámara:</strong> {focusPct}%
            </p>
            <p>
              <strong>Alertas acumuladas:</strong> {tabSwitches} / {MAX_ALLOWED_STRIKES}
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

  // ==================== SCREEN: PRE-EXAM INSTRUCTIONS + MANDATORY CAMERA CHECK ====================
  if (showInstructions) {
    const canStart = hasLiveCameraTrack() && cameraState === 'active' && liveFrame.status === 'focused';

    return (
      <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex items-center justify-center p-3.5 sm:p-6">
        <div className="corp-card max-w-2xl w-full rounded-md p-5 sm:p-8 space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-zinc-200">
            <img src={BRANDING.symbolLogoUrl} alt="Símbolo" className="h-8 w-8 object-contain" />
            <button
              type="button"
              onClick={handleCancelFromInstructions}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-black"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver
            </button>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
              Instrucciones y Verificación de Cámara
            </p>
            <h1 className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-black">
              {exam.title}
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-zinc-600 leading-relaxed">{exam.description}</p>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded bg-zinc-50 border border-zinc-200 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">Duración</p>
              <p className="mt-0.5 text-sm sm:text-base font-semibold text-black tabular-nums">
                {exam.duration_minutes} min
              </p>
            </div>
            <div className="rounded bg-zinc-50 border border-zinc-200 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">Preguntas</p>
              <p className="mt-0.5 text-sm sm:text-base font-semibold text-black tabular-nums">
                {questions.length} ítems
              </p>
            </div>
            <div className="rounded bg-zinc-50 border border-zinc-200 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">Cámara</p>
              <p className="mt-0.5 text-sm sm:text-base font-semibold text-black">Obligatoria</p>
            </div>
          </div>

          {/* Mandatory Camera Calibration Box */}
          <div className="rounded-md border border-zinc-300 bg-zinc-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-black">
                <Camera className="w-4 h-4" />
                <span>Paso obligatorio: Encender cámara frontal</span>
              </div>
              {cameraState === 'active' && (
                <span
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold border ${
                    liveFrame.status === 'focused'
                      ? 'bg-black text-white border-black'
                      : 'bg-amber-50 text-amber-900 border-amber-300'
                  }`}
                >
                  {liveFrame.status === 'focused' ? '✓ Rostro enfocado' : 'Ajusta tu posición'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
              {/* Live Camera Viewport */}
              <div className="sm:col-span-5 relative aspect-[4/3] w-full rounded bg-zinc-950 overflow-hidden border border-zinc-300 flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover scale-x-[-1] ${
                    cameraState === 'active' ? 'block' : 'hidden'
                  }`}
                />

                {cameraState === 'active' && (
                  <div className="pointer-events-none absolute inset-0">
                    {/* Center face guide */}
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div
                        className={`w-28 h-36 rounded-full border-2 border-dashed transition ${
                          liveFrame.status === 'focused'
                            ? 'border-emerald-400/90'
                            : liveFrame.status === 'phone_detected' ||
                              liveFrame.status === 'face_covered' ||
                              liveFrame.status === 'camera_blocked'
                            ? 'border-red-500'
                            : 'border-amber-400/90'
                        }`}
                      />
                    </div>

                    {/* Live AI Detection Box (mirrored horizontally to match scale-x-[-1] video) */}
                    {liveFrame.highlightBox && (
                      <div
                        className={`absolute border-2 ${
                          liveFrame.highlightBox.severity === 'danger'
                            ? 'border-red-500 bg-red-500/15'
                            : liveFrame.highlightBox.severity === 'warn'
                            ? 'border-amber-400'
                            : 'border-emerald-400/80'
                        }`}
                        style={{
                          left: `${Math.max(0, (1 - liveFrame.highlightBox.x - liveFrame.highlightBox.w) * 100)}%`,
                          top: `${liveFrame.highlightBox.y * 100}%`,
                          width: `${liveFrame.highlightBox.w * 100}%`,
                          height: `${liveFrame.highlightBox.h * 100}%`,
                        }}
                      >
                        <span
                          className={`absolute -top-4 left-0 px-1 py-0.5 text-[8px] font-bold text-white whitespace-nowrap ${
                            liveFrame.highlightBox.severity === 'danger'
                              ? 'bg-red-600'
                              : liveFrame.highlightBox.severity === 'warn'
                              ? 'bg-amber-600'
                              : 'bg-emerald-600'
                          }`}
                        >
                          {liveFrame.highlightBox.label}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {cameraState !== 'active' && (
                  <div className="text-center p-4 text-zinc-400 space-y-2">
                    <CameraOff className="w-7 h-7 mx-auto opacity-75" />
                    <p className="text-[11px]">Cámara apagada</p>
                  </div>
                )}
              </div>

              {/* Camera Controls & Instructions */}
              <div className="sm:col-span-7 space-y-2.5 text-xs text-zinc-600">
                <p className="leading-relaxed">
                  Para garantizar la transparencia y evitar fotografías de la pantalla con otros dispositivos, la
                  cámara permanecerá encendida verificando que te mantienes enfocada en el examen.
                </p>

                {cameraState === 'active' ? (
                  <div
                    className={`rounded p-2.5 text-xs font-medium border ${
                      liveFrame.status === 'focused'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    {liveFrame.message}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={cameraState === 'requesting'}
                    onClick={requestCameraAccess}
                    className="corp-btn-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded px-4 py-2.5 text-xs font-semibold"
                  >
                    {cameraState === 'requesting' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Solicitando permiso...
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" />
                        Encender Cámara Ahora
                      </>
                    )}
                  </button>
                )}

                {cameraError && (
                  <p className="text-xs text-red-700 font-medium leading-relaxed">{cameraError}</p>
                )}
              </div>
            </div>
          </div>

          <div className="rounded bg-zinc-50 border border-zinc-200 p-3.5 text-xs text-zinc-700 leading-relaxed flex items-start gap-2.5">
            <Info className="w-4 h-4 text-black shrink-0 mt-0.5" />
            <p>
              <strong>Indicaciones:</strong> {exam.instructions}
            </p>
          </div>

          {/* Strict Anti-Cheat Notice */}
          <div className="rounded border border-red-200 bg-red-50 p-3.5 text-xs text-red-900 space-y-1">
            <div className="flex items-center gap-2 font-semibold text-red-950">
              <Lock className="w-4 h-4 shrink-0 text-red-700" />
              <span>Supervisión estricta (regla de 2 oportunidades)</span>
            </div>
            <p className="leading-relaxed">
              Cambiar de pestaña/app, tapar la cámara, desviar el rostro de forma prolongada o intentar copiar/pegar
              respuestas activa una alerta de última oportunidad. Al segundo incidente el examen se{' '}
              <strong>cierra y envía automáticamente</strong>.
            </p>
          </div>

          <div className="pt-1 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={handleCancelFromInstructions}
              className="corp-btn-secondary w-full sm:w-auto rounded px-5 py-2.5 text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!canStart}
              onClick={handleStartExamNow}
              className="corp-btn-primary w-full sm:w-auto rounded px-7 py-3 sm:py-2.5 text-xs font-semibold uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {canStart ? 'Iniciar Examen con Cámara Activa' : 'Enciende y enfoca tu cámara para iniciar'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== ACTIVE PROCTORED EXAM ====================
  const wordsCount = (currentAnswer?.text_answer || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex flex-col select-none">
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white">
        <div className="max-w-4xl mx-auto px-3.5 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src={BRANDING.symbolLogoUrl} alt="Símbolo" className="h-7 w-7 object-contain shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-black truncate">{exam.short_title}</p>
              <p className="text-[11px] text-zinc-500 tabular-nums">
                P{currentIndex + 1}/{questions.length} · {answeredCount} resp.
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

            {/* Live Focus Telemetry Pill */}
            <div
              title="Enfoque detectado en cámara"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] sm:text-[11px] font-semibold border tabular-nums ${
                liveFrame.status !== 'focused'
                  ? 'bg-red-50 border-red-300 text-red-800'
                  : 'bg-zinc-50 border-zinc-200 text-zinc-700'
              }`}
            >
              <Eye className="w-3 h-3" />
              <span>{focusPct}%</span>
            </div>

            {/* Live Strike Pill */}
            <div
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] sm:text-[11px] font-semibold border ${
                tabSwitches > 0
                  ? 'bg-red-600 border-red-600 text-white'
                  : 'bg-zinc-50 border-zinc-200 text-zinc-600'
              }`}
            >
              <ShieldAlert className="w-3 h-3" />
              <span className="hidden xs:inline">{tabSwitches > 0 ? 'Última oport.' : 'Activa'}</span>
              <span className="xs:hidden">{tabSwitches}/2</span>
            </div>

            {/* Timer */}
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

        <div className="w-full h-1 bg-zinc-100">
          <div
            className="h-full bg-black transition-all duration-300"
            style={{ width: `${questions.length ? ((currentIndex + 1) / questions.length) * 100 : 0}%` }}
          />
        </div>
      </header>

      {/* Real-time Camera Focus Warning Banner */}
      {focusAlertBanner && (
        <div className="bg-red-600 text-white px-4 py-2 text-xs text-center font-medium flex items-center justify-center gap-2">
          <Camera className="w-4 h-4 shrink-0" />
          <span>{focusAlertBanner}</span>
        </div>
      )}

      {/* Inline Copy/Paste Blocked Notice */}
      {copyBlockedNotice && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2 text-xs text-red-900 text-center font-medium">
          {copyBlockedNotice}
        </div>
      )}

      {/* Main Question Workspace */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-6 py-4 sm:py-7 pb-28 sm:pb-10 flex flex-col justify-between gap-5">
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

            {/* LIKERT */}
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

            {/* DISC */}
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

            {/* OPEN TEXT */}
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
                    Palabras: <strong className="text-black tabular-nums">{wordsCount}</strong> (mínimo recomendado:{' '}
                    {currentQuestion.rubric?.min_words || 25})
                  </span>
                  <span>Pegado bloqueado · Redacción propia</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Navigation + Question Map */}
        <div className="space-y-3">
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

      {/* Floating Compact Live Camera Proctoring Monitor (Desktop bottom-right, Mobile above bottom bar) */}
      <div className="fixed bottom-[66px] right-3 sm:bottom-5 sm:right-5 z-30 bg-white border border-zinc-300 rounded-md shadow-lg overflow-hidden w-24 sm:w-36">
        <div className="relative aspect-[4/3] bg-zinc-950">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover scale-x-[-1]"
          />
          <span
            className={`absolute top-1.5 left-1.5 w-2 h-2 rounded-full ${
              liveFrame.status === 'focused' ? 'bg-emerald-400' : 'bg-red-500 animate-pulse'
            }`}
          />
        </div>
        <div className="px-2 py-1 bg-white border-t border-zinc-200 flex items-center justify-between text-[10px] font-medium text-zinc-700">
          <span
            className={`truncate ${
              liveFrame.status === 'phone_detected' || liveFrame.status === 'face_covered'
                ? 'text-red-700 font-bold'
                : ''
            }`}
          >
            {liveFrame.status === 'focused'
              ? 'Enfocada'
              : liveFrame.status === 'phone_detected'
              ? '¡Celular!'
              : liveFrame.status === 'face_covered'
              ? 'Cubierto'
              : liveFrame.status === 'camera_blocked'
              ? 'Tapada'
              : 'Sin foco'}
          </span>
          <span className="font-bold text-black tabular-nums">{focusPct}%</span>
        </div>
      </div>

      {/* Fixed Mobile Bottom Navigation */}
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

      {/* ==================== HARD CAMERA-OFF LOCK OVERLAY (CANNOT SEE EXAM WITHOUT LIVE CAMERA) ==================== */}
      {cameraLockActive && !terminatedByProctor && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-white/95 backdrop-blur-md p-4">
          <div className="corp-card max-w-md w-full rounded-md p-6 border-2 border-red-600 shadow-2xl space-y-4 text-center">
            <div className="w-12 h-12 rounded bg-red-600 text-white flex items-center justify-center mx-auto">
              <CameraOff className="w-6 h-6" />
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-red-700">
                Examen Bloqueado · Requisito Obligatorio
              </p>
              <h3 className="text-lg font-bold text-black">
                Tu cámara se apagó o perdió el permiso
              </h3>
              <p className="text-xs text-zinc-600 leading-relaxed">
                No puedes visualizar ni responder las preguntas mientras tu cámara esté desactivada. Reactiva el
                permiso de cámara ahora mismo para continuar.
              </p>
            </div>

            <div className="rounded bg-red-50 border border-red-200 p-3 text-xs text-red-900 font-semibold tabular-nums">
              Cierre automático del examen en: {cameraReconnectCountdown} segundos
            </div>

            {cameraError && (
              <p className="text-xs text-red-700 leading-relaxed">{cameraError}</p>
            )}

            <button
              type="button"
              disabled={cameraState === 'requesting'}
              onClick={requestCameraAccess}
              className="corp-btn-primary w-full rounded py-3 text-xs font-semibold uppercase tracking-wider inline-flex items-center justify-center gap-2"
            >
              {cameraState === 'requesting' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Activando cámara...
                </>
              ) : (
                <>
                  <Camera className="w-4 h-4" />
                  Reactivar Cámara para Continuar
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ==================== STRIKE 1 BLOCKING WARNING MODAL ==================== */}
      {strikeModalReason && !terminatedByProctor && !cameraLockActive && (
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
                <strong>Motivo detectado:</strong> {strikeModalReason}
              </p>
              <p>
                No está permitido cambiar de página, usar herramientas de IA, tapar la cámara ni fotografiar la
                pantalla con otro dispositivo.
              </p>
              <p className="font-semibold">
                Si vuelve a ocurrir una segunda infracción, el examen se dará por terminado y enviado automáticamente.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setStrikeModalReason(null)}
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
              modificarse y la cámara se apagará automáticamente.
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
