export type ExamCategory =
  | 'personalidad'
  | 'disc'
  | 'inteligencia_emocional'
  | 'cognitivo'
  | 'calculo'
  | 'ventas'
  | 'atencion_cliente'
  | 'etica'
  | 'practico';

export type QuestionType =
  | 'likert'
  | 'disc_choice'
  | 'multiple_choice'
  | 'situational'
  | 'open_text';

export type CandidateStatus =
  | 'registrada'
  | 'en_evaluacion'
  | 'completada'
  | 'preseleccionada'
  | 'entrevista'
  | 'contratada'
  | 'descartada';

export type RecommendationLevel =
  | 'altamente_recomendada'
  | 'recomendada'
  | 'recomendada_con_reservas'
  | 'no_recomendada'
  | 'pendiente';

export type DiscTrait = 'D' | 'I' | 'S' | 'C';

export interface QuestionOption {
  id: string;
  label: string;
  text: string;
  score: number;
  is_correct?: boolean;
  trait?: DiscTrait;
  dimension?: string;
  red_flag?: boolean;
}

export interface Question {
  id: string;
  exam_id: string;
  order_index: number;
  question_type: QuestionType;
  prompt: string;
  context?: string | null;
  dimension?: string | null;
  reverse_scored?: boolean;
  points: number;
  options: QuestionOption[];
  rubric?: {
    criteria?: string[];
    keywords?: string[];
    min_words?: number;
    example_good_answer?: string;
  } | null;
}

export interface Exam {
  id: string;
  code: string;
  title: string;
  short_title: string;
  category: ExamCategory;
  description: string;
  instructions: string;
  duration_minutes: number;
  default_weight: number;
  passing_score: number;
  order_index: number;
  is_active: boolean;
  requires_manual_review: boolean;
  questions?: Question[];
  question_count?: number;
}

export interface PositionExamLink {
  exam_id: string;
  weight: number;
  is_required: boolean;
  order_index: number;
}

export interface Position {
  id: string;
  code: string;
  title: string;
  department: string;
  description: string;
  is_active: boolean;
  allow_public_registration: boolean;
  passing_score: number;
  ideal_profile: Record<string, number>;
  created_at?: string;
  position_exams?: PositionExamLink[];
}

export interface AdminUser {
  id: string;
  username: string;
  full_name: string;
  role: 'superadmin' | 'reclutador' | 'psicologo';
  email?: string | null;
  is_active: boolean;
  last_login_at?: string | null;
  created_at?: string;
}

export interface AdminSession {
  token: string;
  admin: AdminUser;
  expires_at: string;
}

export interface Candidate {
  id: string;
  access_code: string;
  position_id: string;
  position_title?: string;
  full_name: string;
  document_id: string;
  email: string;
  phone: string;
  city?: string | null;
  years_experience?: string | null;
  status: CandidateStatus;
  overall_score: number | null;
  recommendation: RecommendationLevel;
  integrity_flags: string[];
  admin_notes?: string | null;
  created_at: string;
  completed_at?: string | null;
}

export interface ExamAnswerInput {
  question_id: string;
  selected_option_id?: string | null;
  likert_value?: number | null;
  disc_most_trait?: DiscTrait | null;
  disc_least_trait?: DiscTrait | null;
  text_answer?: string | null;
}

export interface ExamAnswerRecord extends ExamAnswerInput {
  id?: string;
  attempt_id?: string;
  auto_score: number;
  manual_score?: number | null;
  max_points: number;
  grader_notes?: string | null;
  answered_at?: string;
}

export interface ProctoringSnapshotRecord {
  timestamp: string;
  reason:
    | 'inicio'
    | 'periodica'
    | 'alerta_enfoque'
    | 'alerta_salida'
    | 'multiples_rostros'
    | 'camara_tapada'
    | 'celular_detectado'
    | 'rostro_cubierto';
  data_url: string;
  note?: string;
}

export interface ExamProctoringRecord {
  camera_enabled: boolean;
  ai_vision_active?: boolean;
  focus_percentage: number;
  total_checks: number;
  focused_checks: number;
  face_absent_events: number;
  phone_detected_events?: number;
  multiple_faces_events: number;
  camera_blocked_events: number;
  terminated_reason?: string | null;
  snapshots: ProctoringSnapshotRecord[];
}

export interface ExamInterpretation {
  summary: string;
  level: 'Sobresaliente' | 'Alto' | 'Adecuado' | 'En Desarrollo' | 'Bajo';
  archetype?: string;
  strengths: string[];
  risks: string[];
  sincerity_score?: number;
  sincerity_alert?: boolean;
  red_flags?: string[];
  proctoring?: ExamProctoringRecord;
}

export interface ExamAttempt {
  id: string;
  candidate_id: string;
  exam_id: string;
  status: 'en_progreso' | 'completado' | 'pendiente_revision';
  started_at: string;
  completed_at?: string | null;
  duration_seconds: number;
  tab_switches: number;
  copy_attempts: number;
  raw_score: number;
  max_score: number;
  percentage: number;
  dimension_scores: Record<string, number>;
  interpretation: ExamInterpretation | null;
  manual_review_pending: boolean;
  answers?: ExamAnswerRecord[];
}

export interface CandidateFullDossier {
  candidate: Candidate;
  position: Position;
  exams: Exam[];
  attempts: ExamAttempt[];
}

export interface CandidateSession {
  candidate: Candidate;
  position: Position;
  exams: Exam[];
  attempts: ExamAttempt[];
}

export interface DiagnosticReport {
  overallScore: number;
  recommendation: RecommendationLevel;
  recommendationLabel: string;
  completedCount: number;
  totalRequired: number;
  strengths: string[];
  improvementAreas: string[];
  alerts: string[];
  interviewQuestions: string[];
  bigFiveScores: Record<string, number> | null;
  sincerityScore: number | null;
  discScores: Record<DiscTrait, number> | null;
  discArchetype: string | null;
  radarData: Array<{
    area: string;
    postulante: number;
    perfilIdeal: number;
  }>;
  totalTabSwitches: number;
  totalDurationSeconds: number;
}
