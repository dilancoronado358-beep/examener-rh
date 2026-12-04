import React, { useMemo, useState } from 'react';
import {
  ClipboardCheck,
  Clock,
  Copy,
  Eye,
  Link2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CATEGORY_LABELS, RECOMMENDATION_LABELS, STATUS_LABELS } from '../../lib/seedData';
import type { Candidate, Exam, ExamAttempt, Position } from '../../types';

interface DashboardOverviewProps {
  positions: Position[];
  exams: Exam[];
  candidates: Candidate[];
  attempts: ExamAttempt[];
  onOpenInviteModal: () => void;
  onInspectCandidate: (candidate: Candidate) => void;
  onNavigateToCandidates: () => void;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  positions,
  exams,
  candidates,
  attempts,
  onOpenInviteModal,
  onInspectCandidate,
  onNavigateToCandidates,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);

  const defaultPosition = positions[0];
  const publicApplyUrl = defaultPosition
    ? `${window.location.origin}/?vacante=${defaultPosition.id}`
    : window.location.origin;

  const stats = useMemo(() => {
    const total = candidates.length;
    const completed = candidates.filter((c) =>
      ['completada', 'preseleccionada', 'entrevista', 'contratada'].includes(c.status)
    ).length;
    const scoredCandidates = candidates.filter((c) => c.overall_score !== null);
    const avgScore =
      scoredCandidates.length > 0
        ? Math.round(
            scoredCandidates.reduce((sum, c) => sum + Number(c.overall_score || 0), 0) /
              scoredCandidates.length
          )
        : 0;
    const highlyRecommended = candidates.filter(
      (c) => c.recommendation === 'altamente_recomendada' || c.recommendation === 'recomendada'
    ).length;
    const pendingManual = attempts.filter((a) => a.manual_review_pending).length;

    return { total, completed, avgScore, highlyRecommended, pendingManual };
  }, [candidates, attempts]);

  const hasFinishedAttempts = useMemo(
    () => attempts.some((a) => a.status !== 'en_progreso'),
    [attempts]
  );

  const examAverageChartData = useMemo(() => {
    return exams.map((exam) => {
      const finishedAttempts = attempts.filter(
        (a) => a.exam_id === exam.id && a.status !== 'en_progreso'
      );
      const avg =
        finishedAttempts.length > 0
          ? Math.round(
              finishedAttempts.reduce((sum, a) => sum + Number(a.percentage || 0), 0) /
                finishedAttempts.length
            )
          : 0;
      return {
        name: exam.short_title.replace('Psicotécnico ', ''),
        promedio: avg,
        evaluadas: finishedAttempts.length,
        categoria: CATEGORY_LABELS[exam.category] || exam.category,
      };
    });
  }, [exams, attempts]);

  const funnelData = useMemo(() => {
    const stages = [
      { key: 'registrada', label: 'Registradas' },
      { key: 'en_evaluacion', label: 'En Evaluación' },
      { key: 'completada', label: 'Evaluación Completa' },
      { key: 'preseleccionada', label: 'Preseleccionadas' },
      { key: 'entrevista', label: 'En Entrevista' },
      { key: 'contratada', label: 'Contratadas' },
    ];
    const maxCount = Math.max(1, candidates.length);
    return stages.map((st) => {
      const count = candidates.filter((c) => c.status === st.key).length;
      return { ...st, count, pct: Math.round((count / maxCount) * 100) };
    });
  }, [candidates]);

  const topCandidates = useMemo(() => {
    return [...candidates]
      .sort((a, b) => Number(b.overall_score ?? -1) - Number(a.overall_score ?? -1))
      .slice(0, 6);
  }, [candidates]);

  const handleCopyApplyLink = async () => {
    await navigator.clipboard.writeText(publicApplyUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  return (
    <div className="space-y-6">
      {/* Formal Executive Title Header (Zero bubbly pills) */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-zinc-200">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
            Convocatoria Vigente · {defaultPosition?.title || 'Asesora Comercial'}
          </p>
          <h2 className="mt-1 text-2xl font-semibold text-black tracking-tight">
            Resumen Ejecutivo de Selección
          </h2>
          <p className="text-xs text-zinc-500 mt-1">
            {exams.length} módulos de evaluación activos ·{' '}
            {exams.reduce((sum, e) => sum + (e.questions?.length || 0), 0)} reactivos configurados en base de datos.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
          <button
            type="button"
            onClick={handleCopyApplyLink}
            className="corp-btn-secondary inline-flex items-center justify-center gap-2 rounded px-4 py-2.5 sm:py-2 text-xs font-medium"
          >
            {copiedLink ? (
              <>
                <ClipboardCheck className="w-3.5 h-3.5 text-black" />
                Enlace copiado
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5 text-zinc-600" />
                Copiar Enlace de Postulación
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenInviteModal}
            className="corp-btn-primary inline-flex items-center justify-center gap-2 rounded px-4 py-2.5 sm:py-2 text-xs font-semibold"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Invitar Postulante
          </button>
        </div>
      </section>

      {/* Unified Institutional 5-Column KPI Strip (Seamless on mobile 2-col and desktop 5-col) */}
      <section className="bg-zinc-200 border border-zinc-200 rounded-md overflow-hidden grid grid-cols-2 lg:grid-cols-5 gap-px">
        <div className="bg-white p-4 sm:p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            Postulantes
          </p>
          <p className="mt-1.5 sm:mt-2 text-2xl sm:text-3xl font-semibold text-black tabular-nums">{stats.total}</p>
          <p className="mt-1 text-[11px] text-zinc-500">En {positions.length} vacante(s)</p>
        </div>

        <div className="bg-white p-4 sm:p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            Completadas
          </p>
          <p className="mt-1.5 sm:mt-2 text-2xl sm:text-3xl font-semibold text-black tabular-nums">{stats.completed}</p>
          <p className="mt-1 text-[11px] text-zinc-500">Batería finalizada</p>
        </div>

        <div className="bg-white p-4 sm:p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            Promedio Global
          </p>
          <p className="mt-1.5 sm:mt-2 text-2xl sm:text-3xl font-semibold text-black tabular-nums">{stats.avgScore}%</p>
          <p className="mt-1 text-[11px] text-zinc-500">Puntaje ponderado</p>
        </div>

        <div className="bg-white p-4 sm:p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            Recomendadas
          </p>
          <p className="mt-1.5 sm:mt-2 text-2xl sm:text-3xl font-semibold text-black tabular-nums">{stats.highlyRecommended}</p>
          <p className="mt-1 text-[11px] text-zinc-500">Aptas para entrevista</p>
        </div>

        <div className="bg-white p-4 sm:p-5 col-span-2 lg:col-span-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            Revisión Manual
          </p>
          <p className="mt-1.5 sm:mt-2 text-2xl sm:text-3xl font-semibold text-black tabular-nums">{stats.pendingManual}</p>
          <p className="mt-1 text-[11px] text-zinc-500">Casos abiertos pendientes</p>
        </div>
      </section>

      {/* Main Analytics + Process Funnel */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Exam Performance Chart OR Clean Structured Battery Matrix when 0 completed */}
        <div className="bg-white border border-zinc-200 rounded-md p-6 lg:col-span-2">
          <div className="flex items-start justify-between gap-4 pb-4 mb-4 border-b border-zinc-100">
            <div>
              <h3 className="text-sm font-semibold text-black">
                {hasFinishedAttempts
                  ? 'Rendimiento Promedio por Módulo de Evaluación'
                  : 'Batería Psicométrica Configurada — Asesora Comercial'}
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                {hasFinishedAttempts
                  ? 'Promedio porcentual acumulado en cada una de las 9 competencias evaluadas'
                  : 'Estructura ponderada activa (se graficarán los promedios automáticamente al recibir respuestas)'}
              </p>
            </div>
            <span className="text-[11px] font-medium text-zinc-500 tabular-nums shrink-0">
              {exams.length} módulos · 100%
            </span>
          </div>

          {hasFinishedAttempts ? (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={examAverageChartData}
                  margin={{ top: 8, right: 12, left: -16, bottom: 28 }}
                >
                  <CartesianGrid strokeDasharray="2 3" stroke="#e4e4e7" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#52525b', fontSize: 10 }}
                    angle={-20}
                    textAnchor="end"
                    interval={0}
                    axisLine={{ stroke: '#d4d4d8' }}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: '#52525b', fontSize: 11 }}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111111',
                      borderColor: '#27272a',
                      borderRadius: '4px',
                      fontSize: '12px',
                      color: '#ffffff',
                    }}
                    formatter={(value: number) => [`${value}%`, 'Promedio']}
                  />
                  <Bar dataKey="promedio" fill="#111111" radius={[2, 2, 0, 0]} maxBarSize={30} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-[10px] uppercase tracking-wider text-zinc-500">
                    <th className="py-2 pr-3 font-semibold">Módulo</th>
                    <th className="py-2 px-3 font-semibold">Área</th>
                    <th className="py-2 px-3 font-semibold text-right">Reactivos</th>
                    <th className="py-2 px-3 font-semibold text-right">Tiempo</th>
                    <th className="py-2 pl-3 font-semibold text-right">Peso</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {exams.map((ex) => {
                    const linkWeight =
                      defaultPosition?.position_exams?.find((l) => l.exam_id === ex.id)?.weight ??
                      ex.default_weight;
                    return (
                      <tr key={ex.id} className="hover:bg-zinc-50/80">
                        <td className="py-2.5 pr-3 font-medium text-zinc-900">{ex.short_title}</td>
                        <td className="py-2.5 px-3 text-zinc-500">
                          {CATEGORY_LABELS[ex.category] || ex.category}
                        </td>
                        <td className="py-2.5 px-3 text-right text-zinc-700 tabular-nums">
                          {ex.questions?.length || 0}
                        </td>
                        <td className="py-2.5 px-3 text-right text-zinc-700 tabular-nums">
                          {ex.duration_minutes} min
                        </td>
                        <td className="py-2.5 pl-3 text-right font-semibold text-black tabular-nums">
                          {linkWeight}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Column: Clean Institutional Selection Funnel */}
        <div className="bg-white border border-zinc-200 rounded-md p-6 flex flex-col justify-between">
          <div>
            <div className="pb-4 mb-4 border-b border-zinc-100">
              <h3 className="text-sm font-semibold text-black">Embudo de Selección</h3>
              <p className="text-xs text-zinc-500 mt-0.5">Postulantes por etapa del proceso</p>
            </div>

            <div className="space-y-4">
              {funnelData.map((stage) => (
                <div key={stage.key}>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-zinc-700">{stage.label}</span>
                    <span className="font-semibold text-black tabular-nums">{stage.count}</span>
                  </div>
                  <div className="w-full h-1.5 bg-zinc-100 overflow-hidden">
                    <div
                      className="h-full bg-black transition-all duration-500"
                      style={{ width: `${stage.count > 0 ? Math.max(6, stage.pct) : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-zinc-200 text-xs text-zinc-500 flex items-center justify-between">
            <span>Enlace de postulación directa</span>
            <button
              type="button"
              onClick={handleCopyApplyLink}
              className="inline-flex items-center gap-1 text-black hover:underline font-semibold"
            >
              <Copy className="w-3.5 h-3.5" />
              Copiar URL
            </button>
          </div>
        </div>
      </section>

      {/* Top Candidates Table */}
      <section className="bg-white border border-zinc-200 rounded-md p-6">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-zinc-100">
          <div>
            <h3 className="text-sm font-semibold text-black">
              Directorio de Postulantes Evaluadas
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Ordenadas por calificación global ponderada
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateToCandidates}
            className="text-xs font-semibold text-black hover:underline"
          >
            Ver directorio completo →
          </button>
        </div>

        {topCandidates.length === 0 ? (
          <div className="border border-dashed border-zinc-200 rounded bg-zinc-50/50 py-10 px-6 text-center">
            <Users className="w-7 h-7 text-zinc-400 mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-zinc-900">Sin postulantes registradas aún</p>
            <p className="text-xs text-zinc-500 mt-1 max-w-md mx-auto">
              Genere una invitación con código único para enviar por WhatsApp o comparta el enlace público de la
              vacante Asesora Comercial.
            </p>
            <button
              type="button"
              onClick={onOpenInviteModal}
              className="corp-btn-primary mt-4 inline-flex items-center gap-2 rounded px-4 py-2 text-xs font-semibold"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Registrar Primera Invitación
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 text-[10px] uppercase tracking-wider text-zinc-500">
                  <th className="py-2.5 px-3 font-semibold">Postulante</th>
                  <th className="py-2.5 px-3 font-semibold">Vacante</th>
                  <th className="py-2.5 px-3 font-semibold">Avance</th>
                  <th className="py-2.5 px-3 font-semibold">Puntaje</th>
                  <th className="py-2.5 px-3 font-semibold">Dictamen</th>
                  <th className="py-2.5 px-3 font-semibold">Estado</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Expediente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-sm">
                {topCandidates.map((cand) => {
                  const candAttempts = attempts.filter(
                    (a) => a.candidate_id === cand.id && a.status !== 'en_progreso'
                  );
                  const rec =
                    RECOMMENDATION_LABELS[cand.recommendation] || RECOMMENDATION_LABELS.pendiente;
                  const st = STATUS_LABELS[cand.status] || STATUS_LABELS.registrada;
                  return (
                    <tr key={cand.id} className="hover:bg-zinc-50 transition">
                      <td className="py-3 px-3">
                        <p className="font-semibold text-black">{cand.full_name}</p>
                        <p className="text-xs text-zinc-500">
                          {cand.email} · <span className="font-mono text-zinc-800">{cand.access_code}</span>
                        </p>
                      </td>
                      <td className="py-3 px-3 text-xs text-zinc-700">
                        {cand.position_title || 'Asesora Comercial'}
                      </td>
                      <td className="py-3 px-3 text-xs text-zinc-600 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-zinc-400" />
                          {candAttempts.length}/{exams.length}
                        </span>
                      </td>
                      <td className="py-3 px-3 tabular-nums">
                        {cand.overall_score !== null ? (
                          <span className="text-sm font-bold text-black">
                            {Math.round(Number(cand.overall_score))}%
                          </span>
                        ) : (
                          <span className="text-xs text-zinc-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium ${rec.color}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${rec.dot}`} />
                          {rec.label}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${st.color}`}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectCandidate(cand)}
                          className="corp-btn-secondary inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Ver Informe
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
