import React, { useState } from 'react';
import {
  Briefcase,
  Check,
  ClipboardCheck,
  Copy,
  Edit3,
  Globe,
  Loader2,
  Plus,
  Save,
  X,
} from 'lucide-react';
import { adminSavePosition } from '../../lib/supabase';
import type { Exam, Position, PositionExamLink } from '../../types';

interface PositionsManagerProps {
  token: string;
  positions: Position[];
  exams: Exam[];
  onDataChanged: () => Promise<void>;
}

export const PositionsManager: React.FC<PositionsManagerProps> = ({
  token,
  positions,
  exams,
  onDataChanged,
}) => {
  const [editingPosition, setEditingPosition] = useState<Partial<Position> | null>(null);
  const [examLinks, setExamLinks] = useState<PositionExamLink[]>([]);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const openEditor = (pos?: Position) => {
    if (pos) {
      setEditingPosition({ ...pos });
      setExamLinks(
        pos.position_exams && pos.position_exams.length > 0
          ? pos.position_exams.map((l) => ({ ...l }))
          : exams.map((e, i) => ({
              exam_id: e.id,
              weight: e.default_weight,
              is_required: true,
              order_index: i + 1,
            }))
      );
    } else {
      setEditingPosition({
        title: '',
        department: '',
        description: '',
        is_active: true,
        allow_public_registration: true,
        passing_score: 70,
        ideal_profile: {
          personalidad: 80,
          disc: 75,
          inteligencia_emocional: 80,
          cognitivo: 75,
          calculo: 70,
          ventas: 80,
          atencion_cliente: 80,
          etica: 90,
          practico: 75,
        },
      });
      setExamLinks(
        exams.map((e, i) => ({
          exam_id: e.id,
          weight: e.default_weight,
          is_required: true,
          order_index: i + 1,
        }))
      );
    }
  };

  const toggleExamInPosition = (exam: Exam) => {
    setExamLinks((prev) => {
      const exists = prev.some((l) => l.exam_id === exam.id);
      if (exists) return prev.filter((l) => l.exam_id !== exam.id);
      return [
        ...prev,
        {
          exam_id: exam.id,
          weight: exam.default_weight || 10,
          is_required: true,
          order_index: prev.length + 1,
        },
      ];
    });
  };

  const updateWeight = (examId: string, weight: number) => {
    setExamLinks((prev) =>
      prev.map((l) => (l.exam_id === examId ? { ...l, weight: Math.max(0, weight) } : l))
    );
  };

  const totalWeight = examLinks.reduce((sum, l) => sum + Number(l.weight || 0), 0);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPosition?.title?.trim()) return;
    setSaving(true);
    try {
      const orderedLinks = examLinks.map((l, idx) => ({ ...l, order_index: idx + 1 }));
      await adminSavePosition(token, editingPosition, orderedLinks);
      await onDataChanged();
      setEditingPosition(null);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyUrl = async (posId: string) => {
    const url = `${window.location.origin}/?vacante=${posId}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(posId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-zinc-950">Vacantes y Perfiles de Cargo</h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Configura qué evaluaciones y ponderaciones aplican para Asesora Comercial o cualquier nueva vacante.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openEditor()}
          className="corp-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold"
        >
          <Plus className="w-4 h-4" />
          Nueva Vacante / Puesto
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {positions.map((pos) => {
          const linked = pos.position_exams || [];
          const weightSum = linked.reduce((s, l) => s + Number(l.weight || 0), 0);
          return (
            <div key={pos.id} className="corp-card rounded-xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-zinc-950 text-white flex items-center justify-center shrink-0">
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-semibold text-zinc-950">{pos.title}</h3>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold border ${
                          pos.is_active
                            ? 'bg-zinc-950 border-zinc-950 text-white'
                            : 'bg-zinc-100 border-zinc-200 text-zinc-500'
                        }`}
                      >
                        {pos.is_active ? 'Activa' : 'Cerrada'}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5">{pos.department}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openEditor(pos)}
                  className="corp-btn-secondary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Editar
                </button>
              </div>

              <p className="text-xs text-zinc-600 leading-relaxed">{pos.description}</p>

              <div className="space-y-2 pt-3 border-t border-zinc-200">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Exámenes asignados ({linked.length})</span>
                  <span>
                    Suma de pesos:{' '}
                    <strong className={weightSum === 100 ? 'text-zinc-950' : 'text-amber-800'}>
                      {weightSum}%
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {linked.map((link) => {
                    const ex = exams.find((e) => e.id === link.exam_id);
                    return (
                      <span
                        key={link.exam_id}
                        className="rounded-md bg-zinc-50 border border-zinc-200 px-2.5 py-1 text-[11px] text-zinc-700"
                      >
                        {ex?.short_title || link.exam_id}{' '}
                        <strong className="text-zinc-950 tabular-nums">{link.weight}%</strong>
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 text-zinc-500">
                  <Globe className="w-3.5 h-3.5 text-zinc-700" />
                  {pos.allow_public_registration
                    ? 'Registro público habilitado'
                    : 'Solo con código de invitación'}
                </span>

                <button
                  type="button"
                  onClick={() => handleCopyUrl(pos.id)}
                  className="inline-flex items-center gap-1.5 text-zinc-950 hover:underline font-semibold"
                >
                  {copiedId === pos.id ? (
                    <>
                      <ClipboardCheck className="w-3.5 h-3.5 text-emerald-700" />
                      Enlace copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copiar enlace de postulación
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Position Editor Modal (Fixed Header + Scrollable Body + Fixed Footer) */}
      {editingPosition && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="corp-card max-w-2xl w-full max-h-[90vh] flex flex-col rounded-md shadow-2xl overflow-hidden">
            <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-zinc-200 bg-white">
              <h3 className="text-sm font-semibold text-black">
                {editingPosition.id ? 'Editar Vacante' : 'Crear Nueva Vacante'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPosition(null)}
                className="p-1 rounded text-zinc-400 hover:text-black hover:bg-zinc-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto min-h-0 px-5 sm:px-6 py-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Nombre del puesto *</label>
                    <input
                      type="text"
                      required
                      value={editingPosition.title || ''}
                      onChange={(e) => setEditingPosition({ ...editingPosition, title: e.target.value })}
                      placeholder="Ej. Asesora Comercial Senior"
                      className="corp-input w-full rounded px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Área / Departamento</label>
                    <input
                      type="text"
                      value={editingPosition.department || ''}
                      onChange={(e) => setEditingPosition({ ...editingPosition, department: e.target.value })}
                      placeholder="Ej. Dirección Comercial"
                      className="corp-input w-full rounded px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Descripción de la búsqueda</label>
                  <textarea
                    rows={2}
                    value={editingPosition.description || ''}
                    onChange={(e) => setEditingPosition({ ...editingPosition, description: e.target.value })}
                    className="corp-input w-full rounded p-2.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Puntaje aprobatorio (%)</label>
                    <input
                      type="number"
                      min={40}
                      max={100}
                      value={editingPosition.passing_score || 70}
                      onChange={(e) =>
                        setEditingPosition({ ...editingPosition, passing_score: Number(e.target.value) })
                      }
                      className="corp-input w-full rounded px-3 py-2 text-sm"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 sm:pt-4">
                    <input
                      type="checkbox"
                      checked={editingPosition.is_active !== false}
                      onChange={(e) => setEditingPosition({ ...editingPosition, is_active: e.target.checked })}
                    />
                    Vacante activa
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 sm:pt-4">
                    <input
                      type="checkbox"
                      checked={editingPosition.allow_public_registration !== false}
                      onChange={(e) =>
                        setEditingPosition({
                          ...editingPosition,
                          allow_public_registration: e.target.checked,
                        })
                      }
                    />
                    Permitir autorregistro
                  </label>
                </div>

                <div className="space-y-2 pt-3 border-t border-zinc-200">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-black">Matriz de Exámenes y Pesos</span>
                    <span className={totalWeight === 100 ? 'text-black font-semibold' : 'text-amber-800 font-medium'}>
                      Total pesos: {totalWeight}% {totalWeight !== 100 && '(recomendado 100%)'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {exams.map((ex) => {
                      const link = examLinks.find((l) => l.exam_id === ex.id);
                      const checked = Boolean(link);
                      return (
                        <div
                          key={ex.id}
                          className={`rounded px-3.5 py-2.5 border flex items-center justify-between gap-3 ${
                            checked ? 'bg-zinc-50 border-zinc-400' : 'bg-white border-zinc-200 opacity-65'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleExamInPosition(ex)}
                            className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                          >
                            <span
                              className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-black border-black text-white'
                                  : 'border-zinc-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span className="text-xs font-medium text-zinc-900 truncate">{ex.short_title}</span>
                          </button>

                          {checked && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[11px] text-zinc-500">Peso:</span>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={link?.weight ?? 10}
                                onChange={(e) => updateWeight(ex.id, Number(e.target.value))}
                                className="corp-input w-16 rounded px-2 py-1 text-xs text-center"
                              />
                              <span className="text-xs text-zinc-500">%</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="shrink-0 flex items-center justify-end gap-2 px-5 sm:px-6 py-3.5 border-t border-zinc-200 bg-zinc-50">
                <button
                  type="button"
                  onClick={() => setEditingPosition(null)}
                  className="corp-btn-secondary rounded px-4 py-2 text-xs font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="corp-btn-primary inline-flex items-center gap-2 rounded px-5 py-2 text-xs font-semibold"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar Vacante
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
