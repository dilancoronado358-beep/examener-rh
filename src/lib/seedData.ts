import type { Exam, Position } from '../types/index.ts';
import { PSYCHOLOGICAL_EXAMS } from './examsPsychological.ts';
import { COMMERCIAL_AND_COGNITIVE_EXAMS } from './examsCommercialCognitive.ts';

export const SEED_EXAMS: Exam[] = [
  ...PSYCHOLOGICAL_EXAMS,
  ...COMMERCIAL_AND_COGNITIVE_EXAMS,
].sort((a, b) => a.order_index - b.order_index);

export const DEFAULT_POSITION_ID = 'pos-asesora-comercial';

export const SEED_POSITIONS: Position[] = [
  {
    id: DEFAULT_POSITION_ID,
    code: 'ASESORA_COMERCIAL',
    title: 'Asesora Comercial',
    department: 'Dirección Comercial y Ventas',
    description:
      'Batería integral de evaluación psicológica, conductual, cognitiva, numérica, ética y de competencias comerciales diseñada para seleccionar Asesoras Comerciales de alto rendimiento.',
    is_active: true,
    allow_public_registration: true,
    passing_score: 70,
    ideal_profile: {
      personalidad: 82,
      disc: 80,
      inteligencia_emocional: 84,
      cognitivo: 72,
      calculo: 75,
      ventas: 88,
      atencion_cliente: 86,
      etica: 92,
      practico: 82,
    },
    position_exams: [
      { exam_id: 'exam-big-five', weight: 15, is_required: true, order_index: 1 },
      { exam_id: 'exam-disc', weight: 10, is_required: true, order_index: 2 },
      { exam_id: 'exam-ie', weight: 10, is_required: true, order_index: 3 },
      { exam_id: 'exam-cognitivo', weight: 8, is_required: true, order_index: 4 },
      { exam_id: 'exam-calculo', weight: 10, is_required: true, order_index: 5 },
      { exam_id: 'exam-ventas', weight: 20, is_required: true, order_index: 6 },
      { exam_id: 'exam-atencion', weight: 10, is_required: true, order_index: 7 },
      { exam_id: 'exam-etica', weight: 10, is_required: true, order_index: 8 },
      { exam_id: 'exam-practico', weight: 7, is_required: true, order_index: 9 },
    ],
  },
];

export const CATEGORY_LABELS: Record<string, string> = {
  personalidad: 'Psicológico (Big Five)',
  disc: 'Conductual (DISC)',
  inteligencia_emocional: 'Inteligencia Emocional',
  cognitivo: 'Psicotécnico Cognitivo',
  calculo: 'Cálculo Comercial',
  ventas: 'Ventas y Negociación',
  atencion_cliente: 'Atención al Cliente',
  etica: 'Ética e Integridad',
  practico: 'Casos Prácticos',
};

export const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  registrada: { label: 'Registrada', color: 'bg-zinc-100 text-zinc-700 border-zinc-200' },
  en_evaluacion: { label: 'En Evaluación', color: 'bg-zinc-100 text-zinc-900 border-zinc-300' },
  completada: { label: 'Evaluación Completa', color: 'bg-zinc-900 text-white border-zinc-900' },
  preseleccionada: { label: 'Preseleccionada', color: 'bg-zinc-900 text-white border-zinc-900' },
  entrevista: { label: 'En Entrevista', color: 'bg-zinc-800 text-white border-zinc-800' },
  contratada: { label: 'Contratada', color: 'bg-emerald-50 text-emerald-900 border-emerald-200' },
  descartada: { label: 'Descartada', color: 'bg-red-50 text-red-900 border-red-200' },
};

export const RECOMMENDATION_LABELS: Record<string, { label: string; color: string; dot: string }> = {
  altamente_recomendada: {
    label: 'Altamente Recomendada',
    color: 'bg-zinc-950 text-white border-zinc-950',
    dot: 'bg-emerald-400',
  },
  recomendada: {
    label: 'Recomendada',
    color: 'bg-zinc-100 text-zinc-900 border-zinc-300',
    dot: 'bg-zinc-900',
  },
  recomendada_con_reservas: {
    label: 'Con Reservas',
    color: 'bg-amber-50 text-amber-900 border-amber-200',
    dot: 'bg-amber-500',
  },
  no_recomendada: {
    label: 'No Recomendada',
    color: 'bg-red-50 text-red-900 border-red-200',
    dot: 'bg-red-600',
  },
  pendiente: {
    label: 'Evaluación Pendiente',
    color: 'bg-zinc-50 text-zinc-600 border-zinc-200',
    dot: 'bg-zinc-400',
  },
};
