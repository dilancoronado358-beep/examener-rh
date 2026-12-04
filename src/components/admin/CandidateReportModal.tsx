import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Brain,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileEdit,
  Loader2,
  Mail,
  MapPin,
  MessageSquareText,
  Phone,
  Printer,
  Save,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { BRANDING } from '../../config/branding';
import { buildDiagnosticReport } from '../../lib/scoring';
import { RECOMMENDATION_LABELS, STATUS_LABELS } from '../../lib/seedData';
import { adminGradeAnswer, adminUpdateCandidate } from '../../lib/supabase';
import type {
  Candidate,
  CandidateStatus,
  Exam,
  ExamAttempt,
  Position,
} from '../../types';

interface CandidateReportModalProps {
  token: string;
  candidate: Candidate;
  position: Position;
  exams: Exam[];
  attempts: ExamAttempt[];
  onClose: () => void;
  onDataChanged: () => Promise<void>;
}

const DISC_LABELS: Record<'D' | 'I' | 'S' | 'C', { name: string; color: string; desc: string }> = {
  D: { name: 'Dominancia (D)', color: 'bg-zinc-950', desc: 'Impulso a resultados, cierre firme y reto' },
  I: { name: 'Influencia (I)', color: 'bg-zinc-700', desc: 'Persuasión, carisma y conexión comercial' },
  S: { name: 'Estabilidad (S)', color: 'bg-zinc-500', desc: 'Empatía, servicio constante y fidelización' },
  C: { name: 'Cumplimiento (C)', color: 'bg-zinc-400', desc: 'Precisión, análisis técnico y procesos' },
};

export const CandidateReportModal: React.FC<CandidateReportModalProps> = ({
  token,
  candidate,
  position,
  exams,
  attempts,
  onClose,
  onDataChanged,
}) => {
  const [status, setStatus] = useState<CandidateStatus>(candidate.status);
  const [notes, setNotes] = useState(candidate.admin_notes || '');
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaSavedMsg, setMetaSavedMsg] = useState<string | null>(null);
  const [expandedExamId, setExpandedExamId] = useState<string | null>(null);

  const [gradeDrafts, setGradeDrafts] = useState<Record<string, { score: string; notes: string }>>(() => {
    const map: Record<string, { score: string; notes: string }> = {};
    for (const att of attempts) {
      for (const ans of att.answers || []) {
        if (ans.id && ans.text_answer !== null && ans.text_answer !== undefined) {
          map[ans.id] = {
            score: String(ans.manual_score ?? ans.auto_score ?? 0),
            notes: ans.grader_notes || '',
          };
        }
      }
    }
    return map;
  });
  const [savingAnswerId, setSavingAnswerId] = useState<string | null>(null);

  const positionExams = useMemo(() => {
    if (position.position_exams && position.position_exams.length > 0) {
      const orderMap = new Map(position.position_exams.map((l) => [l.exam_id, l.order_index]));
      return exams
        .filter((e) => orderMap.has(e.id))
        .sort((a, b) => (orderMap.get(a.id) ?? 99) - (orderMap.get(b.id) ?? 99));
    }
    return exams;
  }, [exams, position]);

  const diagnostic = useMemo(
    () =>
      buildDiagnosticReport({
        candidate,
        position,
        exams: positionExams,
        attempts,
      }),
    [candidate, position, positionExams, attempts]
  );

  const attemptByExam = useMemo(() => {
    const m = new Map<string, ExamAttempt>();
    for (const a of attempts) m.set(a.exam_id, a);
    return m;
  }, [attempts]);

  const cameraOverview = useMemo(() => {
    let focusSum = 0;
    let focusCount = 0;
    let absentEvents = 0;
    let phoneEvents = 0;
    let blockedEvents = 0;
    let multiFaceEvents = 0;
    let totalCopyAttempts = 0;
    const snapshots: Array<{
      examTitle: string;
      timestamp: string;
      reason: string;
      data_url: string;
      note?: string;
    }> = [];

    for (const att of attempts) {
      totalCopyAttempts += att.copy_attempts || 0;
      const proc = att.interpretation?.proctoring;
      if (!proc) continue;
      focusSum += proc.focus_percentage;
      focusCount += 1;
      absentEvents += proc.face_absent_events || 0;
      phoneEvents += proc.phone_detected_events || 0;
      blockedEvents += proc.camera_blocked_events || 0;
      multiFaceEvents += proc.multiple_faces_events || 0;

      const exTitle = exams.find((e) => e.id === att.exam_id)?.short_title || 'Examen';
      for (const snap of proc.snapshots || []) {
        snapshots.push({
          examTitle: exTitle,
          timestamp: snap.timestamp,
          reason: snap.reason,
          data_url: snap.data_url,
          note: snap.note,
        });
      }
    }

    return {
      hasCameraData: focusCount > 0,
      avgFocus: focusCount > 0 ? Math.round(focusSum / focusCount) : null,
      absentEvents,
      phoneEvents,
      blockedEvents,
      multiFaceEvents,
      totalCopyAttempts,
      snapshots,
    };
  }, [attempts, exams]);

  const recMeta =
    RECOMMENDATION_LABELS[diagnostic.recommendation] || RECOMMENDATION_LABELS.pendiente;

  const handleSaveMeta = async () => {
    setSavingMeta(true);
    setMetaSavedMsg(null);
    try {
      await adminUpdateCandidate(token, candidate.id, {
        status,
        admin_notes: notes,
        overall_score: diagnostic.completedCount > 0 ? diagnostic.overallScore : undefined,
        recommendation: diagnostic.recommendation,
      });
      await onDataChanged();
      setMetaSavedMsg('Cambios guardados correctamente');
      setTimeout(() => setMetaSavedMsg(null), 2500);
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSaveManualGrade = async (answerId: string, maxPoints: number) => {
    const draft = gradeDrafts[answerId];
    if (!draft) return;
    const numericScore = Math.max(0, Math.min(maxPoints, Number(draft.score) || 0));
    setSavingAnswerId(answerId);
    try {
      await adminGradeAnswer(token, answerId, numericScore, draft.notes);
      await onDataChanged();
    } finally {
      setSavingAnswerId(null);
    }
  };

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}m ${rem}s`;
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs overflow-y-auto p-2 sm:p-6">
      <div className="print-surface max-w-6xl mx-auto rounded-md sm:rounded-xl bg-white border border-zinc-200 shadow-2xl overflow-hidden text-zinc-950">
        {/* Top Modal Controls */}
        <div className="no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-3 sm:py-4 bg-white/95 backdrop-blur-md border-b border-zinc-200">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <img src={BRANDING.symbolLogoUrl} alt="Símbolo" className="w-6 h-6 sm:w-7 sm:h-7 object-contain shrink-0" />
            <div className="min-w-0">
              <h2 className="text-xs sm:text-base font-semibold text-zinc-950 truncate">
                {candidate.full_name}
              </h2>
              <p className="text-[11px] sm:text-xs text-zinc-500 truncate">
                {position.title} · <span className="font-mono text-zinc-900 font-medium">{candidate.access_code}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="corp-btn-primary inline-flex items-center gap-1.5 rounded px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-medium"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Imprimir / Guardar PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Report Body */}
        <div className="p-4 sm:p-8 space-y-6 bg-[#FAFAFA]">
          {/* Print Header */}
          <div className="hidden print-only border-b border-zinc-300 pb-4 mb-4">
            <div className="flex items-center justify-between">
              <img src={BRANDING.mainLogoUrl} alt="Logo" className="h-11 w-auto object-contain" />
              <div className="text-right text-xs text-zinc-600">
                <p className="font-bold text-zinc-950">INFORME PSICOTÉCNICO Y COMERCIAL RRHH</p>
                <p>Emitido: {new Date().toLocaleDateString('es')}</p>
              </div>
            </div>
          </div>

          {/* Candidate Summary + Decision */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="corp-card print-surface rounded-xl p-6 lg:col-span-2 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${recMeta.color}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${recMeta.dot}`} />
                    {recMeta.label}
                  </span>
                  <h3 className="mt-2.5 text-2xl font-bold text-zinc-950 tracking-tight">
                    {candidate.full_name}
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-600">
                    Postulante a <strong className="text-zinc-900">{position.title}</strong> · Experiencia:{' '}
                    {candidate.years_experience || 'No especificada'}
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                    Puntaje Global Ponderado
                  </p>
                  <p className="text-4xl font-bold text-zinc-950 tabular-nums mt-0.5">
                    {diagnostic.completedCount > 0 ? `${diagnostic.overallScore}%` : '—'}
                  </p>
                  <p className="text-xs text-zinc-500 tabular-nums">
                    {diagnostic.completedCount} de {diagnostic.totalRequired} pruebas completadas
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-3 border-t border-zinc-200 text-xs text-zinc-700">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span>Doc: {candidate.document_id}</span>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <Mail className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span className="truncate">{candidate.email}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span>{candidate.phone || 'Sin teléfono'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span>{candidate.city || 'No registrada'}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 text-xs text-zinc-500 pt-1">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Tiempo total:{' '}
                  <strong className="text-zinc-900 tabular-nums">
                    {formatDuration(diagnostic.totalDurationSeconds)}
                  </strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <ShieldAlert
                    className={`w-3.5 h-3.5 ${
                      diagnostic.totalTabSwitches >= 6 ? 'text-amber-700' : 'text-zinc-700'
                    }`}
                  />
                  Cambios de pestaña:{' '}
                  <strong className={diagnostic.totalTabSwitches >= 6 ? 'text-amber-800' : 'text-zinc-900'}>
                    {diagnostic.totalTabSwitches}
                  </strong>
                </span>
              </div>
            </div>

            {/* HR Decision Panel */}
            <div className="no-print corp-card rounded-xl p-5 flex flex-col justify-between space-y-3">
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-900">
                  Decisión de Selección
                </h4>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">Estado del proceso</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as CandidateStatus)}
                    className="corp-input w-full rounded-lg px-3 py-2 text-xs"
                  >
                    {Object.entries(STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                    Observaciones privadas RRHH
                  </label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Notas de entrevista, referencias, expectativa salarial..."
                    className="corp-input w-full rounded-lg p-2.5 text-xs resize-none"
                  />
                </div>
              </div>

              <div className="space-y-2">
                {metaSavedMsg && (
                  <p className="text-[11px] text-emerald-800 font-medium flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {metaSavedMsg}
                  </p>
                )}
                <button
                  type="button"
                  disabled={savingMeta}
                  onClick={handleSaveMeta}
                  className="corp-btn-primary w-full rounded-lg py-2 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {savingMeta ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar Estado y Notas
                </button>
              </div>
            </div>
          </section>

          {/* Psychometric Alerts */}
          {diagnostic.alerts.length > 0 && (
            <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-950 uppercase tracking-wider">
                <AlertTriangle className="w-4 h-4 text-amber-700" />
                Alertas Psicométricas y de Confiabilidad ({diagnostic.alerts.length})
              </div>
              <ul className="space-y-1 text-xs text-amber-900 list-disc pl-5">
                {diagnostic.alerts.map((al, i) => (
                  <li key={i}>{al}</li>
                ))}
              </ul>
            </section>
          )}

          {/* Camera Proctoring Telemetry & Verification Snapshots */}
          {cameraOverview.hasCameraData && (
            <section className="corp-card print-surface rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-200">
                <h4 className="text-sm font-semibold text-black flex items-center gap-2">
                  <Camera className="w-4 h-4 text-black" />
                  Supervisión por Cámara y Verificación de Enfoque
                </h4>
                <span
                  className={`rounded px-2.5 py-0.5 text-xs font-semibold border tabular-nums ${
                    (cameraOverview.avgFocus ?? 100) >= 80
                      ? 'bg-zinc-950 text-white border-zinc-950'
                      : 'bg-red-50 text-red-900 border-red-200'
                  }`}
                >
                  Enfoque promedio: {cameraOverview.avgFocus}%
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div
                  className={`rounded border p-3 ${
                    cameraOverview.phoneEvents > 0
                      ? 'bg-red-50 border-red-200'
                      : 'bg-zinc-50 border-zinc-200'
                  }`}
                >
                  <p className="text-zinc-500 text-[11px]">Celulares detectados</p>
                  <p
                    className={`text-lg font-bold tabular-nums mt-0.5 ${
                      cameraOverview.phoneEvents > 0 ? 'text-red-700' : 'text-black'
                    }`}
                  >
                    {cameraOverview.phoneEvents}
                  </p>
                </div>
                <div className="rounded bg-zinc-50 border border-zinc-200 p-3">
                  <p className="text-zinc-500 text-[11px]">Rostro cubierto / ausente</p>
                  <p className="text-lg font-bold text-black tabular-nums mt-0.5">
                    {cameraOverview.absentEvents}
                  </p>
                </div>
                <div className="rounded bg-zinc-50 border border-zinc-200 p-3">
                  <p className="text-zinc-500 text-[11px]">Cámara tapada</p>
                  <p className="text-lg font-bold text-black tabular-nums mt-0.5">
                    {cameraOverview.blockedEvents}
                  </p>
                </div>
                <div className="rounded bg-zinc-50 border border-zinc-200 p-3">
                  <p className="text-zinc-500 text-[11px]">Múltiples personas</p>
                  <p className="text-lg font-bold text-black tabular-nums mt-0.5">
                    {cameraOverview.multiFaceEvents}
                  </p>
                </div>
                <div className="rounded bg-zinc-50 border border-zinc-200 p-3 col-span-2 sm:col-span-1">
                  <p className="text-zinc-500 text-[11px]">Copiar / pegar</p>
                  <p className="text-lg font-bold text-black tabular-nums mt-0.5">
                    {cameraOverview.totalCopyAttempts}
                  </p>
                </div>
              </div>

              {cameraOverview.snapshots.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-zinc-700 mb-2.5">
                    Capturas de verificación registradas ({cameraOverview.snapshots.length})
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {cameraOverview.snapshots.map((snap, idx) => (
                      <div
                        key={idx}
                        className="rounded border border-zinc-200 overflow-hidden bg-white"
                      >
                        <img
                          src={snap.data_url}
                          alt={`Captura ${snap.reason}`}
                          className="w-full aspect-[4/3] object-cover bg-zinc-950"
                        />
                        <div className="p-2 text-[10px] space-y-0.5">
                          <p className="font-semibold text-black truncate">{snap.examTitle}</p>
                          <p
                            className={`uppercase tracking-wider font-medium ${
                              snap.reason.includes('alerta') ||
                              snap.reason === 'camara_tapada' ||
                              snap.reason === 'multiples_rostros' ||
                              snap.reason === 'celular_detectado' ||
                              snap.reason === 'rostro_cubierto'
                                ? 'text-red-700 font-bold'
                                : 'text-zinc-500'
                            }`}
                          >
                            {snap.reason.replace(/_/g, ' ')}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Radar + Big Five + DISC */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="corp-card print-surface rounded-xl p-5">
              <h4 className="text-sm font-semibold text-zinc-950">
                Mapa de Competencias vs. Perfil Ideal ({position.title})
              </h4>
              <p className="text-xs text-zinc-500 mt-0.5">
                Comparativa entre el desempeño obtenido y el estándar esperado del cargo
              </p>
              <div className="h-[250px] sm:h-[310px] w-full mt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={diagnostic.radarData}>
                    <PolarGrid stroke="#e4e4e7" />
                    <PolarAngleAxis dataKey="area" tick={{ fill: '#3f3f46', fontSize: 10 }} />
                    <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fill: '#71717a', fontSize: 10 }} />
                    <Radar
                      name="Perfil Ideal"
                      dataKey="perfilIdeal"
                      stroke="#a1a1aa"
                      fill="#a1a1aa"
                      fillOpacity={0.12}
                      strokeDasharray="4 4"
                    />
                    <Radar
                      name={candidate.full_name.split(' ')[0]}
                      dataKey="postulante"
                      stroke="#09090b"
                      fill="#09090b"
                      fillOpacity={0.22}
                      strokeWidth={2}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#09090b',
                        borderColor: '#27272a',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#ffffff',
                      }}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="space-y-5">
              {/* Big Five */}
              <div className="corp-card print-surface rounded-xl p-5">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-semibold text-zinc-950 flex items-center gap-2">
                    <Brain className="w-4 h-4 text-zinc-900" />
                    Personalidad Big Five (OCEAN) &amp; Sinceridad
                  </h4>
                  {diagnostic.sincerityScore !== null && (
                    <span
                      className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold border tabular-nums ${
                        diagnostic.sincerityScore < 48
                          ? 'bg-red-50 border-red-200 text-red-900'
                          : 'bg-zinc-100 border-zinc-300 text-zinc-900'
                      }`}
                    >
                      Sinceridad: {diagnostic.sincerityScore}%
                    </span>
                  )}
                </div>

                {diagnostic.bigFiveScores ? (
                  <div className="space-y-2.5">
                    {['Extraversion', 'Responsabilidad', 'Estabilidad Emocional', 'Amabilidad', 'Apertura'].map(
                      (trait) => {
                        const val = diagnostic.bigFiveScores?.[trait] ?? 0;
                        return (
                          <div key={trait}>
                            <div className="flex justify-between text-xs mb-1">
                              <span className="text-zinc-700 font-medium">{trait}</span>
                              <span className="font-semibold text-zinc-950 tabular-nums">{val}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                              <div className="h-full rounded-full bg-zinc-900" style={{ width: `${val}%` }} />
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">Prueba de Personalidad Big Five aún no completada.</p>
                )}
              </div>

              {/* DISC */}
              <div className="corp-card print-surface rounded-xl p-5">
                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                  <h4 className="text-sm font-semibold text-zinc-950 flex items-center gap-2">
                    <Award className="w-4 h-4 text-zinc-900" />
                    Perfil Conductual DISC
                  </h4>
                  {diagnostic.discArchetype && (
                    <span className="rounded-md bg-zinc-950 text-white px-2.5 py-0.5 text-[11px] font-medium">
                      {diagnostic.discArchetype}
                    </span>
                  )}
                </div>

                {diagnostic.discScores ? (
                  <div className="space-y-2.5">
                    {(['D', 'I', 'S', 'C'] as const).map((trait) => {
                      const val = diagnostic.discScores?.[trait] ?? 0;
                      const info = DISC_LABELS[trait];
                      return (
                        <div key={trait}>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-zinc-800 font-medium">
                              {info.name}{' '}
                              <span className="text-zinc-500 font-normal hidden sm:inline">· {info.desc}</span>
                            </span>
                            <span className="font-semibold text-zinc-950 tabular-nums">{val}%</span>
                          </div>
                          <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                            <div className={`h-full rounded-full ${info.color}`} style={{ width: `${val}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">Test DISC aún no completado.</p>
                )}
              </div>
            </div>
          </section>

          {/* Diagnostic Synthesis & Interview Guide */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="corp-card print-surface rounded-xl p-5">
              <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-950 mb-3 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                Principales Fortalezas
              </h4>
              {diagnostic.strengths.length > 0 ? (
                <ul className="space-y-2 text-xs text-zinc-700">
                  {diagnostic.strengths.map((s, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-zinc-900 shrink-0 mt-0.5" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-500">Se completará al finalizar evaluaciones.</p>
              )}
            </div>

            <div className="corp-card print-surface rounded-xl p-5">
              <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-950 mb-3 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Áreas de Desarrollo / Riesgos
              </h4>
              {diagnostic.improvementAreas.length > 0 ? (
                <ul className="space-y-2 text-xs text-zinc-700">
                  {diagnostic.improvementAreas.map((a, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-zinc-900 shrink-0 mt-1.5" />
                      <span>{a}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-500">Sin brechas críticas por debajo del estándar.</p>
              )}
            </div>

            <div className="corp-card print-surface rounded-xl p-5">
              <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-950 mb-3 flex items-center gap-1.5">
                <MessageSquareText className="w-3.5 h-3.5" />
                Guía de Preguntas para Entrevista
              </h4>
              <ol className="space-y-2 text-xs text-zinc-700 list-decimal pl-4">
                {diagnostic.interviewQuestions.map((q, i) => (
                  <li key={i} className="leading-relaxed">
                    {q}
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* Exam-by-Exam Breakdown & Manual Grader */}
          <section className="space-y-3">
            <h4 className="text-sm font-semibold text-zinc-950">
              Resultados Detallados por Examen y Revisión de Respuestas
            </h4>

            <div className="space-y-2.5">
              {positionExams.map((exam) => {
                const attempt = attemptByExam.get(exam.id);
                const isExpanded = expandedExamId === exam.id;
                const questionMap = new Map((exam.questions || []).map((q) => [q.id, q]));

                return (
                  <div key={exam.id} className="corp-card print-surface rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setExpandedExamId(isExpanded ? null : exam.id)}
                      className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-left hover:bg-zinc-50 transition"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-zinc-950">{exam.title}</span>
                          {attempt?.manual_review_pending && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                              <FileEdit className="w-3 h-3" />
                              Requiere Calificación Manual
                            </span>
                          )}
                        </div>
                        {attempt?.interpretation?.summary && (
                          <p className="text-xs text-zinc-500 mt-1">{attempt.interpretation.summary}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-4 shrink-0">
                        {attempt && attempt.status !== 'en_progreso' ? (
                          <>
                            <div className="text-right tabular-nums">
                              <p className="text-lg font-bold text-zinc-950">
                                {Math.round(Number(attempt.percentage))}%
                              </p>
                              <p className="text-[11px] text-zinc-500">
                                {formatDuration(attempt.duration_seconds)} · {attempt.tab_switches} cambios pestaña
                              </p>
                            </div>
                            <span className="no-print text-zinc-400">
                              {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                            </span>
                          </>
                        ) : (
                          <span className="rounded-md bg-zinc-100 border border-zinc-200 px-2.5 py-1 text-xs text-zinc-500">
                            {attempt?.status === 'en_progreso' ? 'En progreso' : 'Pendiente'}
                          </span>
                        )}
                      </div>
                    </button>

                    {isExpanded && attempt && (
                      <div className="px-5 pb-5 pt-3 border-t border-zinc-200 space-y-4 bg-zinc-50">
                        {attempt.dimension_scores && Object.keys(attempt.dimension_scores).length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {Object.entries(attempt.dimension_scores).map(([dim, val]) => (
                              <span
                                key={dim}
                                className="rounded-md bg-white border border-zinc-200 px-2.5 py-1 text-[11px] text-zinc-600 tabular-nums"
                              >
                                {dim}: <strong className="text-zinc-950">{val}%</strong>
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="space-y-3">
                          {(attempt.answers || []).map((ans, idx) => {
                            const q = questionMap.get(ans.question_id);
                            if (!q) return null;
                            const isOpen = q.question_type === 'open_text';
                            const selectedOpt = q.options.find((o) => o.id === ans.selected_option_id);

                            return (
                              <div
                                key={ans.id || `${ans.question_id}-${idx}`}
                                className="rounded-xl bg-white border border-zinc-200 p-4 space-y-2.5"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <p className="text-xs font-medium text-zinc-950 whitespace-pre-line leading-relaxed">
                                    <span className="font-bold mr-1.5">P{q.order_index}.</span>
                                    {q.prompt}
                                  </p>
                                  <span className="shrink-0 rounded-md bg-zinc-100 border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-900 tabular-nums">
                                    {ans.manual_score ?? ans.auto_score} / {ans.max_points} pts
                                  </span>
                                </div>

                                {isOpen ? (
                                  <div className="space-y-3">
                                    <div className="rounded-lg bg-zinc-50 border border-zinc-200 p-3.5 text-xs text-zinc-800 whitespace-pre-line leading-relaxed">
                                      {ans.text_answer || <em className="text-zinc-400">Sin respuesta escrita</em>}
                                    </div>

                                    {q.rubric?.criteria && (
                                      <div className="rounded-lg bg-zinc-100 border border-zinc-200 p-3 text-[11px] text-zinc-700 space-y-1">
                                        <p className="font-semibold text-zinc-950">Rúbrica de evaluación RRHH:</p>
                                        <ul className="list-disc pl-4 space-y-0.5">
                                          {q.rubric.criteria.map((c, ci) => (
                                            <li key={ci}>{c}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}

                                    {ans.id && (
                                      <div className="no-print grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end pt-1">
                                        <div className="sm:col-span-3">
                                          <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                                            Nota manual (0–{ans.max_points})
                                          </label>
                                          <input
                                            type="number"
                                            min={0}
                                            max={ans.max_points}
                                            step={0.5}
                                            value={gradeDrafts[ans.id]?.score ?? String(ans.manual_score ?? ans.auto_score)}
                                            onChange={(e) =>
                                              setGradeDrafts((prev) => ({
                                                ...prev,
                                                [ans.id!]: {
                                                  score: e.target.value,
                                                  notes: prev[ans.id!]?.notes ?? ans.grader_notes ?? '',
                                                },
                                              }))
                                            }
                                            className="corp-input w-full rounded-lg px-3 py-1.5 text-xs"
                                          />
                                        </div>
                                        <div className="sm:col-span-6">
                                          <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                                            Comentario del evaluador
                                          </label>
                                          <input
                                            type="text"
                                            value={gradeDrafts[ans.id]?.notes ?? ans.grader_notes ?? ''}
                                            onChange={(e) =>
                                              setGradeDrafts((prev) => ({
                                                ...prev,
                                                [ans.id!]: {
                                                  score:
                                                    prev[ans.id!]?.score ??
                                                    String(ans.manual_score ?? ans.auto_score),
                                                  notes: e.target.value,
                                                },
                                              }))
                                            }
                                            placeholder="Ej. Buena empatía y cierre concreto, excelente ortografía"
                                            className="corp-input w-full rounded-lg px-3 py-1.5 text-xs"
                                          />
                                        </div>
                                        <div className="sm:col-span-3">
                                          <button
                                            type="button"
                                            disabled={savingAnswerId === ans.id}
                                            onClick={() => handleSaveManualGrade(ans.id!, ans.max_points)}
                                            className="corp-btn-primary w-full rounded-lg py-1.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                                          >
                                            {savingAnswerId === ans.id ? (
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                              <Save className="w-3.5 h-3.5" />
                                            )}
                                            Calificar
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                ) : q.question_type === 'disc_choice' ? (
                                  <div className="flex flex-wrap gap-2 text-xs">
                                    <span className="rounded-md bg-zinc-950 text-white px-2.5 py-0.5 font-medium">
                                      MÁS: Factor {ans.disc_most_trait || '—'}
                                    </span>
                                    <span className="rounded-md bg-zinc-100 border border-zinc-300 text-zinc-800 px-2.5 py-0.5 font-medium">
                                      MENOS: Factor {ans.disc_least_trait || '—'}
                                    </span>
                                  </div>
                                ) : q.question_type === 'likert' ? (
                                  <p className="text-xs text-zinc-600">
                                    Respuesta Likert: <strong className="text-zinc-950">{ans.likert_value ?? '—'} / 5</strong>{' '}
                                    {q.reverse_scored && (
                                      <span className="text-zinc-400">
                                        (ítem inverso · puntaje efectivo: {ans.auto_score})
                                      </span>
                                    )}
                                  </p>
                                ) : (
                                  <p
                                    className={`text-xs ${
                                      selectedOpt?.red_flag
                                        ? 'text-red-700 font-semibold'
                                        : ans.auto_score >= ans.max_points * 0.75
                                        ? 'text-zinc-900 font-medium'
                                        : 'text-zinc-600'
                                    }`}
                                  >
                                    Respondió:{' '}
                                    {selectedOpt ? `${selectedOpt.label}) ${selectedOpt.text}` : 'Sin respuesta'}
                                    {selectedOpt?.red_flag && ' — ALERTA ÉTICA'}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
