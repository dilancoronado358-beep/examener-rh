import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Clock,
  Edit3,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS } from '../../lib/seedData';
import { adminDeleteQuestion, adminSaveExam, adminSaveQuestion } from '../../lib/supabase';
import type { Exam, ExamCategory, Question, QuestionOption, QuestionType } from '../../types';

interface ExamsManagerProps {
  token: string;
  exams: Exam[];
  onDataChanged: () => Promise<void>;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: 'Opción Múltiple (Objetiva)',
  situational: 'Juicio Situacional (Ponderado)',
  likert: 'Escala Likert (1 a 5)',
  disc_choice: 'Elección Forzada DISC',
  open_text: 'Caso Práctico (Respuesta Abierta)',
};

const DEFAULT_LIKERT_OPTIONS: QuestionOption[] = [
  { id: '1', label: '1', text: 'Totalmente en desacuerdo', score: 1 },
  { id: '2', label: '2', text: 'En desacuerdo', score: 2 },
  { id: '3', label: '3', text: 'Neutral / A veces', score: 3 },
  { id: '4', label: '4', text: 'De acuerdo', score: 4 },
  { id: '5', label: '5', text: 'Totalmente de acuerdo', score: 5 },
];

export const ExamsManager: React.FC<ExamsManagerProps> = ({ token, exams, onDataChanged }) => {
  const [selectedExamId, setSelectedExamId] = useState<string>(exams[0]?.id || '');
  const [searchQ, setSearchQ] = useState('');

  const [examModal, setExamModal] = useState<Partial<Exam> | null>(null);
  const [savingExam, setSavingExam] = useState(false);

  const [questionModal, setQuestionModal] = useState<Partial<Question> | null>(null);
  const [savingQuestion, setSavingQuestion] = useState(false);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || exams[0],
    [exams, selectedExamId]
  );

  const filteredQuestions = useMemo(() => {
    const list = selectedExam?.questions || [];
    const q = searchQ.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.prompt.toLowerCase().includes(q) ||
        (item.dimension || '').toLowerCase().includes(q)
    );
  }, [selectedExam, searchQ]);

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examModal?.title?.trim()) return;
    setSavingExam(true);
    try {
      const savedId = await adminSaveExam(token, examModal);
      await onDataChanged();
      setSelectedExamId(savedId);
      setExamModal(null);
    } finally {
      setSavingExam(false);
    }
  };

  const openNewQuestionModal = () => {
    if (!selectedExam) return;
    const defaultType: QuestionType =
      selectedExam.category === 'personalidad' || selectedExam.category === 'inteligencia_emocional'
        ? 'likert'
        : selectedExam.category === 'disc'
        ? 'disc_choice'
        : selectedExam.category === 'practico'
        ? 'open_text'
        : selectedExam.category === 'cognitivo' || selectedExam.category === 'calculo'
        ? 'multiple_choice'
        : 'situational';

    const defaultOptions: QuestionOption[] =
      defaultType === 'likert'
        ? DEFAULT_LIKERT_OPTIONS
        : defaultType === 'open_text'
        ? []
        : defaultType === 'disc_choice'
        ? [
            { id: 'd', label: 'A', text: '', score: 1, trait: 'D' },
            { id: 'i', label: 'B', text: '', score: 1, trait: 'I' },
            { id: 's', label: 'C', text: '', score: 1, trait: 'S' },
            { id: 'c', label: 'D', text: '', score: 1, trait: 'C' },
          ]
        : [
            { id: 'a', label: 'A', text: '', score: defaultType === 'multiple_choice' ? 1 : 4, is_correct: true },
            { id: 'b', label: 'B', text: '', score: 0, is_correct: false },
            { id: 'c', label: 'C', text: '', score: 0, is_correct: false },
            { id: 'd', label: 'D', text: '', score: 0, is_correct: false },
          ];

    setQuestionModal({
      exam_id: selectedExam.id,
      order_index: (selectedExam.questions?.length || 0) + 1,
      question_type: defaultType,
      prompt: '',
      context: '',
      dimension: 'General',
      reverse_scored: false,
      points: defaultType === 'open_text' ? 20 : defaultType === 'likert' ? 5 : defaultType === 'situational' ? 4 : 1,
      options: defaultOptions,
      rubric: defaultType === 'open_text' ? { min_words: 25, criteria: [], keywords: [] } : null,
    });
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionModal?.prompt?.trim() || !questionModal.exam_id) return;
    setSavingQuestion(true);
    try {
      await adminSaveQuestion(token, questionModal);
      await onDataChanged();
      setQuestionModal(null);
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (qId: string) => {
    if (!window.confirm('¿Eliminar esta pregunta del examen?')) return;
    await adminDeleteQuestion(token, qId);
    await onDataChanged();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Exams List (Compact dropdown on mobile, vertical sidebar on desktop) */}
      <div className="lg:col-span-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-950">Exámenes ({exams.length})</h2>
          <button
            type="button"
            onClick={() =>
              setExamModal({
                title: '',
                short_title: '',
                category: 'ventas',
                description: '',
                instructions: 'Lea cuidadosamente cada pregunta y elija la mejor respuesta.',
                duration_minutes: 15,
                default_weight: 10,
                passing_score: 70,
                order_index: exams.length + 1,
                is_active: true,
                requires_manual_review: false,
              })
            }
            className="corp-btn-primary inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo Examen
          </button>
        </div>

        {/* Mobile Exam Selector */}
        <div className="lg:hidden">
          <select
            value={selectedExam?.id || ''}
            onChange={(e) => setSelectedExamId(e.target.value)}
            className="corp-input w-full rounded px-3 py-2.5 text-sm font-medium"
          >
            {exams.map((ex, i) => (
              <option key={ex.id} value={ex.id}>
                {i + 1}. {ex.short_title} ({ex.questions?.length || 0} preg. · {ex.duration_minutes} min)
              </option>
            ))}
          </select>
        </div>

        <div className="hidden lg:block space-y-2">
          {exams.map((exam) => {
            const active = selectedExam?.id === exam.id;
            return (
              <button
                key={exam.id}
                type="button"
                onClick={() => setSelectedExamId(exam.id)}
                className={`w-full text-left rounded-xl p-4 border transition ${
                  active
                    ? 'bg-zinc-950 text-white border-zinc-950 shadow-sm'
                    : 'bg-white text-zinc-950 border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p
                      className={`text-[10px] uppercase tracking-wider font-semibold ${
                        active ? 'text-zinc-400' : 'text-zinc-500'
                      }`}
                    >
                      {CATEGORY_LABELS[exam.category] || exam.category}
                    </p>
                    <p className="text-sm font-semibold truncate mt-0.5">{exam.short_title}</p>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-medium border ${
                      active
                        ? 'bg-zinc-800 border-zinc-700 text-zinc-200'
                        : exam.is_active
                        ? 'bg-zinc-100 border-zinc-200 text-zinc-800'
                        : 'bg-zinc-50 border-zinc-200 text-zinc-400'
                    }`}
                  >
                    {exam.is_active ? 'Activo' : 'Inactivo'}
                  </span>
                </div>
                <div
                  className={`mt-2.5 flex items-center gap-3 text-[11px] tabular-nums ${
                    active ? 'text-zinc-400' : 'text-zinc-500'
                  }`}
                >
                  <span className="flex items-center gap-1">
                    <BookOpen className="w-3 h-3" />
                    {exam.questions?.length || 0} preguntas
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {exam.duration_minutes} min
                  </span>
                  <span>Aprob.: {exam.passing_score}%</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Exam Detail + Questions */}
      <div className="lg:col-span-8 space-y-5">
        {selectedExam && (
          <>
            <div className="corp-card rounded-xl p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                    {CATEGORY_LABELS[selectedExam.category] || selectedExam.category} · {selectedExam.code}
                  </span>
                  <h3 className="mt-1 text-lg font-semibold text-zinc-950">{selectedExam.title}</h3>
                  <p className="mt-1.5 text-xs sm:text-sm text-zinc-600 leading-relaxed">
                    {selectedExam.description}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setExamModal({ ...selectedExam })}
                  className="corp-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Editar Examen
                </button>
              </div>

              <div className="mt-4 pt-4 border-t border-zinc-200 flex flex-wrap gap-5 text-xs text-zinc-500 tabular-nums">
                <span>
                  Duración: <strong className="text-zinc-950">{selectedExam.duration_minutes} min</strong>
                </span>
                <span>
                  Peso sugerido: <strong className="text-zinc-950">{selectedExam.default_weight}%</strong>
                </span>
                <span>
                  Mínimo aprobatorio: <strong className="text-zinc-950">{selectedExam.passing_score}%</strong>
                </span>
                <span>
                  Preguntas: <strong className="text-zinc-950">{selectedExam.questions?.length || 0}</strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Filtrar preguntas por enunciado o dimensión..."
                  className="corp-input w-full rounded-lg pl-9 pr-4 py-2 text-xs"
                />
              </div>

              <button
                type="button"
                onClick={openNewQuestionModal}
                className="corp-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar Pregunta
              </button>
            </div>

            <div className="space-y-3">
              {filteredQuestions.map((q) => (
                <div key={q.id} className="corp-card rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded bg-zinc-950 text-white px-2 py-0.5 font-semibold tabular-nums">
                          #{q.order_index}
                        </span>
                        <span className="rounded bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-zinc-700 font-medium">
                          {QUESTION_TYPE_LABELS[q.question_type]}
                        </span>
                        {q.dimension && (
                          <span className="rounded bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-zinc-800 font-medium">
                            {q.dimension}
                          </span>
                        )}
                        {q.reverse_scored && (
                          <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-amber-900 font-medium">
                            Ítem Inverso
                          </span>
                        )}
                        <span className="text-zinc-500 tabular-nums">{q.points} pts</span>
                      </div>
                      <p className="text-sm text-zinc-950 whitespace-pre-line leading-relaxed pt-1">
                        {q.prompt}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setQuestionModal(JSON.parse(JSON.stringify(q)))}
                        className="p-2 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-600 hover:text-zinc-950 transition"
                        title="Editar pregunta"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteQuestion(q.id)}
                        className="p-2 rounded-lg border border-zinc-200 bg-white hover:bg-red-50 hover:border-red-200 text-zinc-500 hover:text-red-700 transition"
                        title="Eliminar pregunta"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {q.options && q.options.length > 0 && q.question_type !== 'likert' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {q.options.map((opt) => (
                        <div
                          key={opt.id}
                          className={`rounded-lg px-3 py-2 text-xs border ${
                            opt.is_correct || (q.question_type === 'situational' && opt.score >= 4)
                              ? 'bg-zinc-950 text-white border-zinc-950'
                              : opt.red_flag
                              ? 'bg-red-50 border-red-200 text-red-900'
                              : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                          }`}
                        >
                          <span className="font-semibold mr-1.5">{opt.label})</span>
                          {opt.text}
                          <span className="ml-1.5 text-[10px] opacity-75">
                            {opt.trait ? `[${opt.trait}]` : `(${opt.score} pts)`}
                            {opt.red_flag ? ' · Alerta' : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Exam Modal (Fixed Header + Scrollable Body + Fixed Footer) */}
      {examModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-5">
          <div className="corp-card max-w-lg w-full max-h-[90vh] flex flex-col rounded-md shadow-2xl overflow-hidden">
            <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-zinc-200 bg-white">
              <h3 className="text-sm font-semibold text-black">
                {examModal.id ? 'Editar Examen' : 'Crear Nuevo Examen'}
              </h3>
              <button
                type="button"
                onClick={() => setExamModal(null)}
                className="p-1 rounded text-zinc-400 hover:text-black hover:bg-zinc-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveExam} className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto min-h-0 px-5 sm:px-6 py-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Título completo *</label>
                  <input
                    type="text"
                    required
                    value={examModal.title || ''}
                    onChange={(e) => setExamModal({ ...examModal, title: e.target.value })}
                    className="corp-input w-full rounded px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Nombre corto *</label>
                    <input
                      type="text"
                      required
                      value={examModal.short_title || ''}
                      onChange={(e) => setExamModal({ ...examModal, short_title: e.target.value })}
                      className="corp-input w-full rounded px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Categoría</label>
                    <select
                      value={examModal.category || 'ventas'}
                      onChange={(e) => setExamModal({ ...examModal, category: e.target.value as ExamCategory })}
                      className="corp-input w-full rounded px-3 py-2 text-sm"
                    >
                      {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Descripción</label>
                  <textarea
                    rows={2}
                    value={examModal.description || ''}
                    onChange={(e) => setExamModal({ ...examModal, description: e.target.value })}
                    className="corp-input w-full rounded p-2.5 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Instrucciones</label>
                  <textarea
                    rows={2}
                    value={examModal.instructions || ''}
                    onChange={(e) => setExamModal({ ...examModal, instructions: e.target.value })}
                    className="corp-input w-full rounded p-2.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Minutos</label>
                    <input
                      type="number"
                      min={1}
                      value={examModal.duration_minutes || 15}
                      onChange={(e) => setExamModal({ ...examModal, duration_minutes: Number(e.target.value) })}
                      className="corp-input w-full rounded px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Peso (%)</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={examModal.default_weight || 10}
                      onChange={(e) => setExamModal({ ...examModal, default_weight: Number(e.target.value) })}
                      className="corp-input w-full rounded px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Aprobación (%)</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={examModal.passing_score || 70}
                      onChange={(e) => setExamModal({ ...examModal, passing_score: Number(e.target.value) })}
                      className="corp-input w-full rounded px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-zinc-700 pt-1">
                  <input
                    type="checkbox"
                    checked={examModal.is_active !== false}
                    onChange={(e) => setExamModal({ ...examModal, is_active: e.target.checked })}
                  />
                  Examen activo y disponible para vacantes
                </label>
              </div>

              <div className="shrink-0 flex justify-end gap-2 px-5 sm:px-6 py-3.5 border-t border-zinc-200 bg-zinc-50">
                <button
                  type="button"
                  onClick={() => setExamModal(null)}
                  className="corp-btn-secondary rounded px-4 py-2 text-xs font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingExam}
                  className="corp-btn-primary inline-flex items-center gap-2 rounded px-5 py-2 text-xs font-semibold"
                >
                  {savingExam ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar Examen
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Question Modal (Fixed Header + Scrollable Body + Fixed Footer) */}
      {questionModal && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="corp-card max-w-2xl w-full max-h-[90vh] flex flex-col rounded-md shadow-2xl overflow-hidden">
            <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-zinc-200 bg-white">
              <h3 className="text-sm font-semibold text-black">
                {questionModal.id ? 'Editar Pregunta' : 'Nueva Pregunta'}
              </h3>
              <button
                type="button"
                onClick={() => setQuestionModal(null)}
                className="p-1 rounded text-zinc-400 hover:text-black hover:bg-zinc-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQuestion} className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto min-h-0 px-5 sm:px-6 py-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Tipo de pregunta</label>
                    <select
                      value={questionModal.question_type || 'situational'}
                      onChange={(e) => {
                        const nextType = e.target.value as QuestionType;
                        setQuestionModal({
                          ...questionModal,
                          question_type: nextType,
                          options:
                            nextType === 'likert'
                              ? DEFAULT_LIKERT_OPTIONS
                              : nextType === 'open_text'
                              ? []
                              : questionModal.options && questionModal.options.length > 0
                              ? questionModal.options
                              : [
                                  { id: 'a', label: 'A', text: '', score: 4 },
                                  { id: 'b', label: 'B', text: '', score: 2 },
                                  { id: 'c', label: 'C', text: '', score: 1 },
                                  { id: 'd', label: 'D', text: '', score: 0 },
                                ],
                        });
                      }}
                      className="corp-input w-full rounded px-3 py-2 text-xs"
                    >
                      {Object.entries(QUESTION_TYPE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Dimensión / Rasgo</label>
                    <input
                      type="text"
                      value={questionModal.dimension || ''}
                      onChange={(e) => setQuestionModal({ ...questionModal, dimension: e.target.value })}
                      placeholder="Ej. Manejo de Objeciones"
                      className="corp-input w-full rounded px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Puntaje máximo</label>
                    <input
                      type="number"
                      min={1}
                      value={questionModal.points || 1}
                      onChange={(e) => setQuestionModal({ ...questionModal, points: Number(e.target.value) })}
                      className="corp-input w-full rounded px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Enunciado de la pregunta *</label>
                  <textarea
                    rows={3}
                    required
                    value={questionModal.prompt || ''}
                    onChange={(e) => setQuestionModal({ ...questionModal, prompt: e.target.value })}
                    className="corp-input w-full rounded p-2.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Contexto o tabla adicional (opcional)
                  </label>
                  <textarea
                    rows={2}
                    value={questionModal.context || ''}
                    onChange={(e) => setQuestionModal({ ...questionModal, context: e.target.value })}
                    className="corp-input w-full rounded p-2.5 text-xs"
                  />
                </div>

                {questionModal.question_type === 'likert' && (
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-700">
                    <input
                      type="checkbox"
                      checked={Boolean(questionModal.reverse_scored)}
                      onChange={(e) =>
                        setQuestionModal({ ...questionModal, reverse_scored: e.target.checked })
                      }
                    />
                    Puntuación inversa
                  </label>
                )}

                {(questionModal.question_type === 'multiple_choice' ||
                  questionModal.question_type === 'situational' ||
                  questionModal.question_type === 'disc_choice') && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-zinc-900">Opciones de respuesta</p>
                    {(questionModal.options || []).map((opt, idx) => (
                      <div
                        key={opt.id || idx}
                        className="grid grid-cols-12 gap-2 items-center rounded bg-zinc-50 border border-zinc-200 p-2"
                      >
                        <span className="col-span-1 text-center text-xs font-bold text-zinc-900">
                          {opt.label}
                        </span>
                        <input
                          type="text"
                          value={opt.text}
                          onChange={(e) => {
                            const next = [...(questionModal.options || [])];
                            next[idx] = { ...opt, text: e.target.value };
                            setQuestionModal({ ...questionModal, options: next });
                          }}
                          placeholder="Texto de la opción..."
                          className="col-span-7 corp-input rounded px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          value={opt.score}
                          onChange={(e) => {
                            const next = [...(questionModal.options || [])];
                            const val = Number(e.target.value);
                            next[idx] = { ...opt, score: val, is_correct: val > 0 };
                            setQuestionModal({ ...questionModal, options: next });
                          }}
                          title="Puntaje de esta opción"
                          className="col-span-2 corp-input rounded px-2 py-1.5 text-xs text-center"
                        />
                        <label className="col-span-2 flex items-center justify-center gap-1 text-[10px] text-red-700 font-medium">
                          <input
                            type="checkbox"
                            checked={Boolean(opt.red_flag)}
                            onChange={(e) => {
                              const next = [...(questionModal.options || [])];
                              next[idx] = { ...opt, red_flag: e.target.checked };
                              setQuestionModal({ ...questionModal, options: next });
                            }}
                          />
                          Alerta
                        </label>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="shrink-0 flex justify-end gap-2 px-5 sm:px-6 py-3.5 border-t border-zinc-200 bg-zinc-50">
                <button
                  type="button"
                  onClick={() => setQuestionModal(null)}
                  className="corp-btn-secondary rounded px-4 py-2 text-xs font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingQuestion}
                  className="corp-btn-primary inline-flex items-center gap-2 rounded px-5 py-2 text-xs font-semibold"
                >
                  {savingQuestion ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Guardar Pregunta
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
