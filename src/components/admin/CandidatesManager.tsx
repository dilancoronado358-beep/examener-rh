import React, { useMemo, useState } from 'react';
import {
  Check,
  ClipboardCheck,
  Copy,
  Download,
  Eye,
  GitCompare,
  Loader2,
  MessageCircle,
  Search,
  Trash2,
  UserPlus,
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
import { buildDiagnosticReport } from '../../lib/scoring';
import {
  buildEcuadorWhatsAppUrl,
  formatEcuadorPhoneDisplay,
} from '../../lib/phoneEcuador';
import { RECOMMENDATION_LABELS, STATUS_LABELS } from '../../lib/seedData';
import { adminCreateCandidate, adminDeleteCandidate } from '../../lib/supabase';
import type { Candidate, Exam, ExamAttempt, Position } from '../../types';

interface CandidatesManagerProps {
  token: string;
  positions: Position[];
  exams: Exam[];
  candidates: Candidate[];
  attempts: ExamAttempt[];
  inviteModalOpen: boolean;
  onSetInviteModalOpen: (open: boolean) => void;
  onInspectCandidate: (candidate: Candidate) => void;
  onDataChanged: () => Promise<void>;
}

const COMPARE_COLORS = ['#09090b', '#52525b', '#a1a1aa'];

export const CandidatesManager: React.FC<CandidatesManagerProps> = ({
  token,
  positions,
  exams,
  candidates,
  attempts,
  inviteModalOpen,
  onSetInviteModalOpen,
  onInspectCandidate,
  onDataChanged,
}) => {
  const [search, setSearch] = useState('');
  const [filterPosition, setFilterPosition] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterRecommendation, setFilterRecommendation] = useState('all');

  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompareModal, setShowCompareModal] = useState(false);

  const [invPositionId, setInvPositionId] = useState(positions[0]?.id || 'pos-asesora-comercial');
  const [invFullName, setInvFullName] = useState('');
  const [invDocId, setInvDocId] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invPhone, setInvPhone] = useState('');
  const [invCity, setInvCity] = useState('');
  const [invExp, setInvExp] = useState('1 a 3 años');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdCandidate, setCreatedCandidate] = useState<Candidate | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter((c) => {
      if (filterPosition !== 'all' && c.position_id !== filterPosition) return false;
      if (filterStatus !== 'all' && c.status !== filterStatus) return false;
      if (filterRecommendation !== 'all' && c.recommendation !== filterRecommendation) return false;
      if (
        q &&
        !c.full_name.toLowerCase().includes(q) &&
        !c.email.toLowerCase().includes(q) &&
        !c.document_id.toLowerCase().includes(q) &&
        !c.access_code.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [candidates, search, filterPosition, filterStatus, filterRecommendation]);

  const buildCandidateDirectUrl = (code: string) =>
    `${window.location.origin}/?codigo=${encodeURIComponent(code)}`;

  const buildWhatsAppLink = (cand: Candidate) => {
    const url = buildCandidateDirectUrl(cand.access_code);
    const posTitle = cand.position_title || 'Asesora Comercial';
    const message = `Hola ${cand.full_name}, gracias por postular al puesto de ${posTitle}. Te compartimos tu enlace para realizar las evaluaciones de Recursos Humanos:\n\nEnlace: ${url}\nCódigo de acceso: ${cand.access_code}\nCédula registrada: ${cand.document_id}\n\nRecuerda habilitar tu cámara frontal y realizarlo en un lugar tranquilo sin salir de la pantalla. ¡Mucho éxito!`;
    return buildEcuadorWhatsAppUrl(cand.phone || '', message);
  };

  const handleCopyInvite = async (cand: Candidate) => {
    const url = buildCandidateDirectUrl(cand.access_code);
    const text = `Evaluación RRHH (${cand.position_title || 'Asesora Comercial'})\nEnlace: ${url}\nCódigo: ${cand.access_code}\nDocumento: ${cand.document_id}`;
    await navigator.clipboard.writeText(text);
    setCopiedId(cand.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCreateCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!invFullName.trim() || !invDocId.trim() || !invEmail.trim()) {
      setCreateError('Nombre completo, documento y correo son obligatorios.');
      return;
    }
    setCreating(true);
    try {
      const created = await adminCreateCandidate(token, {
        position_id: invPositionId,
        full_name: invFullName.trim(),
        document_id: invDocId.trim(),
        email: invEmail.trim(),
        phone: invPhone.trim() ? formatEcuadorPhoneDisplay(invPhone.trim()) : '',
        city: invCity.trim(),
        years_experience: invExp,
      });
      setCreatedCandidate(created);
      setInvFullName('');
      setInvDocId('');
      setInvEmail('');
      setInvPhone('');
      setInvCity('');
      await onDataChanged();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Error al registrar postulante.');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (cand: Candidate) => {
    if (!window.confirm(`¿Eliminar permanentemente a ${cand.full_name} y todas sus evaluaciones?`)) return;
    await adminDeleteCandidate(token, cand.id);
    setCompareIds((prev) => prev.filter((id) => id !== cand.id));
    await onDataChanged();
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  };

  const handleExportCsv = () => {
    const headers = [
      'Nombre Completo',
      'Documento',
      'Correo',
      'Teléfono',
      'Ciudad',
      'Experiencia',
      'Vacante',
      'Código',
      'Estado',
      'Puntaje Global (%)',
      'Recomendación',
      'Fecha Registro',
    ];
    const rows = filteredCandidates.map((c) => [
      c.full_name,
      c.document_id,
      c.email,
      c.phone,
      c.city || '',
      c.years_experience || '',
      c.position_title || '',
      c.access_code,
      STATUS_LABELS[c.status]?.label || c.status,
      c.overall_score !== null ? String(Math.round(Number(c.overall_score))) : '',
      RECOMMENDATION_LABELS[c.recommendation]?.label || c.recommendation,
      new Date(c.created_at).toLocaleDateString('es'),
    ]);

    const csv =
      '\uFEFF' +
      [headers, ...rows]
        .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
        .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `postulantes-rrhh-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const comparedDossiers = useMemo(() => {
    return compareIds
      .map((id) => {
        const cand = candidates.find((c) => c.id === id);
        if (!cand) return null;
        const pos = positions.find((p) => p.id === cand.position_id) || positions[0];
        if (!pos) return null;
        const candAttempts = attempts.filter((a) => a.candidate_id === cand.id);
        const diag = buildDiagnosticReport({
          candidate: cand,
          position: pos,
          exams,
          attempts: candAttempts,
        });
        return { candidate: cand, diagnostic: diag, attempts: candAttempts };
      })
      .filter(Boolean) as Array<{
      candidate: Candidate;
      diagnostic: ReturnType<typeof buildDiagnosticReport>;
      attempts: ExamAttempt[];
    }>;
  }, [compareIds, candidates, positions, exams, attempts]);

  const compareRadarData = useMemo(() => {
    if (comparedDossiers.length === 0) return [];
    const baseAreas = comparedDossiers[0].diagnostic.radarData.map((r) => r.area);
    return baseAreas.map((area, idx) => {
      const row: Record<string, string | number> = { area };
      comparedDossiers.forEach((d, di) => {
        row[`cand_${di}`] = d.diagnostic.radarData[idx]?.postulante ?? 0;
      });
      return row;
    });
  }, [comparedDossiers]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="corp-card rounded-md p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2 flex-1">
          <div className="relative sm:col-span-2 lg:flex-1 lg:min-w-[220px]">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, documento, correo o código..."
              className="corp-input w-full rounded pl-9 pr-3.5 py-2 text-xs"
            />
          </div>

          <select
            value={filterPosition}
            onChange={(e) => setFilterPosition(e.target.value)}
            className="corp-input rounded px-3 py-2 text-xs w-full lg:w-auto"
          >
            <option value="all">Todas las vacantes</option>
            {positions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="corp-input rounded px-3 py-2 text-xs w-full lg:w-auto"
          >
            <option value="all">Todos los estados</option>
            {Object.entries(STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>

          <select
            value={filterRecommendation}
            onChange={(e) => setFilterRecommendation(e.target.value)}
            className="corp-input rounded px-3 py-2 text-xs w-full lg:w-auto"
          >
            <option value="all">Todas las recomendaciones</option>
            {Object.entries(RECOMMENDATION_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {compareIds.length >= 2 && (
            <button
              type="button"
              onClick={() => setShowCompareModal(true)}
              className="corp-btn-secondary flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded px-3.5 py-2 text-xs font-semibold"
            >
              <GitCompare className="w-3.5 h-3.5" />
              Comparar ({compareIds.length})
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="corp-btn-secondary flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded px-3.5 py-2 text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </button>

          <button
            type="button"
            onClick={() => {
              setCreatedCandidate(null);
              setCreateError(null);
              onSetInviteModalOpen(true);
            }}
            className="corp-btn-primary w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded px-4 py-2.5 sm:py-2 text-xs font-semibold"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Invitar Postulante
          </button>
        </div>
      </div>

      {/* Table (Desktop) + Clean Stacked Cards (Mobile) */}
      <div className="corp-card rounded-md overflow-hidden">
        {filteredCandidates.length === 0 ? (
          <div className="p-10 text-center text-zinc-500 text-sm">
            No se encontraron postulantes con los filtros actuales.
          </div>
        ) : (
          <>
            {/* Mobile Cards View */}
            <div className="md:hidden divide-y divide-zinc-200">
              {filteredCandidates.map((cand) => {
                const candAttempts = attempts.filter((a) => a.candidate_id === cand.id);
                const finishedCount = candAttempts.filter((a) => a.status !== 'en_progreso').length;
                const pendingManual = candAttempts.some((a) => a.manual_review_pending);
                const rec =
                  RECOMMENDATION_LABELS[cand.recommendation] || RECOMMENDATION_LABELS.pendiente;
                const st = STATUS_LABELS[cand.status] || STATUS_LABELS.registrada;
                const selectedForCompare = compareIds.includes(cand.id);

                return (
                  <div key={cand.id} className="p-4 space-y-3 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleCompare(cand.id)}
                          className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            selectedForCompare
                              ? 'bg-black border-black text-white'
                              : 'border-zinc-300 bg-white'
                          }`}
                        >
                          {selectedForCompare && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-black truncate">{cand.full_name}</p>
                          <p className="text-xs text-zinc-500 truncate">
                            Doc: {cand.document_id} · {cand.position_title || 'Asesora Comercial'}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <p className="text-base font-bold text-black">
                          {cand.overall_score !== null ? `${Math.round(Number(cand.overall_score))}%` : '—'}
                        </p>
                        <p className="text-[10px] text-zinc-500">
                          {finishedCount}/{exams.length} pruebas
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${rec.color}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${rec.dot}`} />
                        {rec.label}
                      </span>
                      <span
                        className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-medium ${st.color}`}
                      >
                        {st.label}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-800 bg-zinc-100 border border-zinc-200 rounded px-2 py-0.5">
                        {cand.access_code}
                      </span>
                      {pendingManual && (
                        <span className="text-[10px] text-amber-800 font-semibold">● Revisión pendiente</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onInspectCandidate(cand)}
                        className="corp-btn-primary flex-1 inline-flex items-center justify-center gap-1.5 rounded py-2 text-xs font-semibold"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Ver Informe
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(cand)}
                        className="corp-btn-secondary p-2 rounded"
                        title="Copiar invitación"
                      >
                        {copiedId === cand.id ? (
                          <ClipboardCheck className="w-4 h-4 text-emerald-700" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                      <a
                        href={buildWhatsAppLink(cand)}
                        target="_blank"
                        rel="noreferrer"
                        className="corp-btn-secondary p-2 rounded"
                        title="Enviar por WhatsApp"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleDelete(cand)}
                        className="p-2 rounded border border-zinc-200 text-zinc-500 hover:text-red-700"
                        title="Eliminar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4 w-10 font-semibold">Comp.</th>
                  <th className="py-3 px-3 font-semibold">Postulante</th>
                  <th className="py-3 px-3 font-semibold">Código / Acceso</th>
                  <th className="py-3 px-3 font-semibold">Avance</th>
                  <th className="py-3 px-3 font-semibold">Puntaje</th>
                  <th className="py-3 px-3 font-semibold">Recomendación</th>
                  <th className="py-3 px-3 font-semibold">Estado</th>
                  <th className="py-3 px-4 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-sm">
                {filteredCandidates.map((cand) => {
                  const candAttempts = attempts.filter((a) => a.candidate_id === cand.id);
                  const finishedCount = candAttempts.filter((a) => a.status !== 'en_progreso').length;
                  const pendingManual = candAttempts.some((a) => a.manual_review_pending);
                  const rec =
                    RECOMMENDATION_LABELS[cand.recommendation] || RECOMMENDATION_LABELS.pendiente;
                  const st = STATUS_LABELS[cand.status] || STATUS_LABELS.registrada;
                  const selectedForCompare = compareIds.includes(cand.id);

                  return (
                    <tr key={cand.id} className="hover:bg-zinc-50 transition">
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => toggleCompare(cand.id)}
                          title="Seleccionar hasta 3 postulantes para comparar"
                          className={`w-4 h-4 rounded border flex items-center justify-center transition ${
                            selectedForCompare
                              ? 'bg-zinc-950 border-zinc-950 text-white'
                              : 'border-zinc-300 bg-white hover:border-zinc-600'
                          }`}
                        >
                          {selectedForCompare && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-semibold text-zinc-950">{cand.full_name}</p>
                        <p className="text-xs text-zinc-500">
                          Doc: {cand.document_id} · {cand.email}
                        </p>
                        <p className="text-[11px] text-zinc-600 font-medium">
                          {cand.position_title || 'Asesora Comercial'}
                        </p>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs text-zinc-900 bg-zinc-100 border border-zinc-200 rounded px-2 py-0.5 font-medium">
                            {cand.access_code}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyInvite(cand)}
                            title="Copiar enlace y credenciales"
                            className="p-1.5 rounded-md border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 transition"
                          >
                            {copiedId === cand.id ? (
                              <ClipboardCheck className="w-3.5 h-3.5 text-emerald-700" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <a
                            href={buildWhatsAppLink(cand)}
                            target="_blank"
                            rel="noreferrer"
                            title="Enviar invitación por WhatsApp"
                            className="p-1.5 rounded-md border border-zinc-200 bg-white hover:bg-zinc-950 hover:text-white text-zinc-700 transition"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-xs tabular-nums">
                        <span className="text-zinc-900 font-semibold">
                          {finishedCount} / {exams.length}
                        </span>
                        {pendingManual && (
                          <p className="text-[10px] text-amber-800 font-medium mt-0.5">
                            ● Revisión manual pendiente
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-3 tabular-nums">
                        {cand.overall_score !== null ? (
                          <span className="text-base font-bold text-zinc-950">
                            {Math.round(Number(cand.overall_score))}%
                          </span>
                        ) : (
                          <span className="text-xs text-zinc-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium ${rec.color}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${rec.dot}`} />
                          {rec.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-flex rounded-md border px-2.5 py-1 text-[11px] font-medium ${st.color}`}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInspectCandidate(cand)}
                            className="corp-btn-primary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Informe
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(cand)}
                            title="Eliminar postulante"
                            className="p-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-red-50 hover:border-red-200 text-zinc-500 hover:text-red-700 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* Invite Candidate Modal (Fixed Header + Scrollable Body) */}
      {inviteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-5">
          <div className="corp-card max-w-lg w-full max-h-[90vh] flex flex-col rounded-md shadow-2xl overflow-hidden">
            <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-zinc-200 bg-white">
              <h3 className="text-sm font-semibold text-black flex items-center gap-2">
                <UserPlus className="w-4 h-4" />
                Invitar Nueva Postulante
              </h3>
              <button
                type="button"
                onClick={() => onSetInviteModalOpen(false)}
                className="p-1 rounded text-zinc-400 hover:text-black hover:bg-zinc-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto min-h-0 px-5 sm:px-6 py-4">

            {createdCandidate ? (
              <div className="space-y-4">
                <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-4 text-sm text-zinc-900">
                  <p className="font-semibold text-zinc-950">
                    Invitación generada para {createdCandidate.full_name}
                  </p>
                  <p className="text-xs text-zinc-600 mt-1">
                    Comparte el siguiente código y enlace directo con la candidata.
                  </p>
                  <div className="mt-3 rounded-lg bg-zinc-950 text-zinc-100 p-3.5 space-y-1 text-xs font-mono">
                    <p>
                      Código: <span className="text-white font-bold">{createdCandidate.access_code}</span>
                    </p>
                    <p>Documento: {createdCandidate.document_id}</p>
                    <p className="break-all text-zinc-300">
                      Link: {buildCandidateDirectUrl(createdCandidate.access_code)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => handleCopyInvite(createdCandidate)}
                    className="corp-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copiar Invitación
                  </button>
                  <a
                    href={buildWhatsAppLink(createdCandidate)}
                    target="_blank"
                    rel="noreferrer"
                    className="corp-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Enviar por WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => setCreatedCandidate(null)}
                    className="corp-btn-secondary rounded-lg px-4 py-2 text-xs font-medium"
                  >
                    Crear otra
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateCandidate} className="space-y-3.5">
                {createError && (
                  <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-800">
                    {createError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Vacante *</label>
                  <select
                    value={invPositionId}
                    onChange={(e) => setInvPositionId(e.target.value)}
                    className="corp-input w-full rounded-lg px-3 py-2 text-sm"
                  >
                    {positions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.department})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Nombre completo *</label>
                    <input
                      type="text"
                      value={invFullName}
                      onChange={(e) => setInvFullName(e.target.value)}
                      placeholder="Nombre y apellidos"
                      className="corp-input w-full rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Documento / Cédula *</label>
                    <input
                      type="text"
                      value={invDocId}
                      onChange={(e) => setInvDocId(e.target.value)}
                      placeholder="DNI / Cédula"
                      className="corp-input w-full rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Correo electrónico *</label>
                    <input
                      type="email"
                      value={invEmail}
                      onChange={(e) => setInvEmail(e.target.value)}
                      placeholder="postulante@correo.com"
                      className="corp-input w-full rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      WhatsApp / Celular (Ecuador +593)
                    </label>
                    <input
                      type="tel"
                      value={invPhone}
                      onChange={(e) => setInvPhone(e.target.value)}
                      placeholder="Ej. 0969930639"
                      className="corp-input w-full rounded-lg px-3 py-2 text-sm"
                    />
                    {invPhone.trim() && (
                      <p className="mt-1 text-[10px] text-zinc-500 font-mono">
                        WhatsApp: {formatEcuadorPhoneDisplay(invPhone)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Ciudad</label>
                    <input
                      type="text"
                      value={invCity}
                      onChange={(e) => setInvCity(e.target.value)}
                      placeholder="Ciudad"
                      className="corp-input w-full rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Experiencia comercial</label>
                    <select
                      value={invExp}
                      onChange={(e) => setInvExp(e.target.value)}
                      className="corp-input w-full rounded-lg px-3 py-2 text-sm"
                    >
                      <option value="Sin experiencia previa">Sin experiencia previa</option>
                      <option value="Menos de 1 año">Menos de 1 año</option>
                      <option value="1 a 3 años">1 a 3 años</option>
                      <option value="3 a 5 años">3 a 5 años</option>
                      <option value="Más de 5 años">Más de 5 años</option>
                    </select>
                  </div>
                </div>

                <div className="pt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => onSetInviteModalOpen(false)}
                    className="corp-btn-secondary rounded-lg px-4 py-2 text-xs font-medium"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="corp-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Generar Código de Acceso
                  </button>
                </div>
              </form>
            )}
            </div>
          </div>
        </div>
      )}

      {/* Side-by-Side Candidate Comparator Modal */}
      {showCompareModal && comparedDossiers.length >= 2 && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs overflow-y-auto p-4 sm:p-6">
          <div className="corp-card max-w-5xl mx-auto rounded-2xl p-6 space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-200">
              <div>
                <h3 className="text-base font-semibold text-zinc-950 flex items-center gap-2">
                  <GitCompare className="w-4 h-4" />
                  Comparador Psicotécnico de Postulantes
                </h3>
                <p className="text-xs text-zinc-500">
                  Evaluación comparativa lado a lado para toma de decisión ejecutiva
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCompareModal(false)}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="h-[340px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={compareRadarData}>
                  <PolarGrid stroke="#e4e4e7" />
                  <PolarAngleAxis dataKey="area" tick={{ fill: '#3f3f46', fontSize: 11 }} />
                  <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fill: '#71717a', fontSize: 10 }} />
                  {comparedDossiers.map((d, idx) => (
                    <Radar
                      key={d.candidate.id}
                      name={`${d.candidate.full_name} (${d.diagnostic.overallScore}%)`}
                      dataKey={`cand_${idx}`}
                      stroke={COMPARE_COLORS[idx]}
                      fill={COMPARE_COLORS[idx]}
                      fillOpacity={0.14}
                      strokeWidth={2}
                    />
                  ))}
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

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
                    <th className="py-2.5 px-3 font-semibold">Competencia / Dimensión</th>
                    {comparedDossiers.map((d, idx) => (
                      <th key={d.candidate.id} className="py-2.5 px-3 font-semibold text-zinc-950">
                        <span
                          className="inline-block w-2.5 h-2.5 rounded-full mr-1.5"
                          style={{ backgroundColor: COMPARE_COLORS[idx] }}
                        />
                        {d.candidate.full_name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  <tr className="bg-zinc-50 font-semibold">
                    <td className="py-2.5 px-3 text-zinc-950">Puntaje Global Ponderado</td>
                    {comparedDossiers.map((d) => (
                      <td key={d.candidate.id} className="py-2.5 px-3 text-zinc-950 text-sm tabular-nums">
                        {d.diagnostic.overallScore}%
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 text-zinc-600">Arquetipo DISC</td>
                    {comparedDossiers.map((d) => (
                      <td key={d.candidate.id} className="py-2.5 px-3 text-zinc-900">
                        {d.diagnostic.discArchetype || '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 text-zinc-600">Sinceridad Big Five</td>
                    {comparedDossiers.map((d) => (
                      <td key={d.candidate.id} className="py-2.5 px-3 text-zinc-900 tabular-nums">
                        {d.diagnostic.sincerityScore !== null ? `${d.diagnostic.sincerityScore}%` : '—'}
                      </td>
                    ))}
                  </tr>
                  {exams.map((exam) => (
                    <tr key={exam.id}>
                      <td className="py-2.5 px-3 text-zinc-600">{exam.short_title}</td>
                      {comparedDossiers.map((d) => {
                        const att = d.attempts.find((a) => a.exam_id === exam.id && a.status !== 'en_progreso');
                        return (
                          <td key={d.candidate.id} className="py-2.5 px-3 text-zinc-950 font-semibold tabular-nums">
                            {att ? `${Math.round(Number(att.percentage))}%` : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
