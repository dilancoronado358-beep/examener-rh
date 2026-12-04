import { createClient } from '@supabase/supabase-js';
import { SUPABASE_CONFIG } from '../config/branding';
import type {
  AdminSession,
  AdminUser,
  Candidate,
  CandidateSession,
  CandidateStatus,
  Exam,
  ExamAnswerInput,
  ExamAttempt,
  Position,
  PositionExamLink,
  Question,
  RecommendationLevel,
} from '../types';
import type { ScoredExamResult } from './scoring';

export const supabase = createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.publishableKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const ADMIN_TOKEN_KEY = 'rrhh_admin_session_token';
const CANDIDATE_CODE_KEY = 'rrhh_candidate_access_code';

export function getStoredAdminToken(): string | null {
  return localStorage.getItem(ADMIN_TOKEN_KEY) || sessionStorage.getItem(ADMIN_TOKEN_KEY);
}

export function storeAdminToken(token: string, rememberMe: boolean): void {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  if (rememberMe) {
    localStorage.setItem(ADMIN_TOKEN_KEY, token);
  } else {
    sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
  }
}

export function clearAdminToken(): void {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  sessionStorage.removeItem(ADMIN_TOKEN_KEY);
}

export function getStoredCandidateCode(): string | null {
  return sessionStorage.getItem(CANDIDATE_CODE_KEY) || localStorage.getItem(CANDIDATE_CODE_KEY);
}

export function storeCandidateCode(code: string): void {
  sessionStorage.setItem(CANDIDATE_CODE_KEY, code);
}

export function clearCandidateCode(): void {
  sessionStorage.removeItem(CANDIDATE_CODE_KEY);
  localStorage.removeItem(CANDIDATE_CODE_KEY);
}

function formatSupabaseError(error: { message?: string; code?: string; details?: string } | null): Error {
  if (!error) return new Error('Error desconocido de comunicación con Supabase');
  const msg = error.message || '';
  if (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    msg.includes('Could not find the function') ||
    msg.includes('does not exist')
  ) {
    return new Error(
      'Las tablas y funciones SQL aún no están instaladas en Supabase. Ejecuta el archivo supabase/schema.sql en el SQL Editor de tu proyecto.'
    );
  }
  if (msg.toLowerCase().includes('failed to fetch') || msg.toLowerCase().includes('network')) {
    return new Error(
      'No se pudo conectar con Supabase. Verifica tu conexión a internet o las credenciales en .env.'
    );
  }
  return new Error(msg || 'Error en la operación de base de datos');
}

export interface SystemHealth {
  connected: boolean;
  schemaInstalled: boolean;
  positions_count?: number;
  exams_count?: number;
  questions_count?: number;
  admins_count?: number;
  error?: string;
}

export async function checkSystemHealth(): Promise<SystemHealth> {
  try {
    const { data, error } = await supabase.rpc('rpc_system_health');
    if (error) {
      const missingSchema =
        error.code === 'PGRST202' ||
        error.code === '42883' ||
        (error.message || '').includes('Could not find the function');
      return {
        connected: missingSchema,
        schemaInstalled: false,
        error: formatSupabaseError(error).message,
      };
    }
    return {
      connected: true,
      schemaInstalled: Boolean(data?.ok),
      positions_count: data?.positions_count ?? 0,
      exams_count: data?.exams_count ?? 0,
      questions_count: data?.questions_count ?? 0,
      admins_count: data?.admins_count ?? 0,
    };
  } catch (err) {
    return {
      connected: false,
      schemaInstalled: false,
      error: err instanceof Error ? err.message : 'Error de conexión con Supabase',
    };
  }
}

// =========================================================================
// ADMIN AUTH & DASHBOARD APIs
// =========================================================================

export async function adminLogin(
  username: string,
  password: string,
  rememberMe: boolean
): Promise<AdminSession> {
  const { data, error } = await supabase.rpc('rpc_admin_login', {
    p_username: username,
    p_password: password,
    p_remember_me: rememberMe,
  });
  if (error) throw formatSupabaseError(error);
  const session = data as AdminSession;
  storeAdminToken(session.token, rememberMe);
  return session;
}

export async function verifyAdminSession(): Promise<AdminSession | null> {
  const token = getStoredAdminToken();
  if (!token) return null;
  const { data, error } = await supabase.rpc('rpc_admin_verify_session', { p_token: token });
  if (error) {
    clearAdminToken();
    return null;
  }
  return data as AdminSession;
}

export async function adminLogout(): Promise<void> {
  const token = getStoredAdminToken();
  if (token) {
    try {
      await supabase.rpc('rpc_admin_logout', { p_token: token });
    } catch {
      // Ignore logout RPC failure
    }
  }
  clearAdminToken();
}

export interface AdminDashboardDataset {
  positions: Position[];
  exams: Exam[];
  candidates: Candidate[];
  attempts: ExamAttempt[];
  admins: AdminUser[];
}

export async function fetchAdminDashboardData(token: string): Promise<AdminDashboardDataset> {
  const { data, error } = await supabase.rpc('rpc_admin_dashboard_data', { p_token: token });
  if (error) throw formatSupabaseError(error);
  return data as AdminDashboardDataset;
}

export async function adminCreateCandidate(
  token: string,
  payload: {
    position_id: string;
    full_name: string;
    document_id: string;
    email: string;
    phone?: string;
    city?: string;
    years_experience?: string;
  }
): Promise<Candidate> {
  const { data, error } = await supabase.rpc('rpc_admin_create_candidate', {
    p_token: token,
    p_position_id: payload.position_id,
    p_full_name: payload.full_name,
    p_document_id: payload.document_id,
    p_email: payload.email,
    p_phone: payload.phone || '',
    p_city: payload.city || null,
    p_years_experience: payload.years_experience || null,
  });
  if (error) throw formatSupabaseError(error);
  return data as Candidate;
}

export async function adminUpdateCandidate(
  token: string,
  candidateId: string,
  patch: {
    status?: CandidateStatus;
    admin_notes?: string;
    overall_score?: number;
    recommendation?: RecommendationLevel;
  }
): Promise<void> {
  const { error } = await supabase.rpc('rpc_admin_update_candidate', {
    p_token: token,
    p_candidate_id: candidateId,
    p_status: patch.status ?? null,
    p_admin_notes: patch.admin_notes ?? null,
    p_overall_score: patch.overall_score ?? null,
    p_recommendation: patch.recommendation ?? null,
  });
  if (error) throw formatSupabaseError(error);
}

export async function adminDeleteCandidate(token: string, candidateId: string): Promise<void> {
  const { error } = await supabase.rpc('rpc_admin_delete_candidate', {
    p_token: token,
    p_candidate_id: candidateId,
  });
  if (error) throw formatSupabaseError(error);
}

export async function adminGradeAnswer(
  token: string,
  answerId: string,
  manualScore: number,
  graderNotes: string
): Promise<{
  attempt_id: string;
  raw_score: number;
  max_score: number;
  percentage: number;
  manual_review_pending: boolean;
}> {
  const { data, error } = await supabase.rpc('rpc_admin_grade_answer', {
    p_token: token,
    p_answer_id: answerId,
    p_manual_score: manualScore,
    p_grader_notes: graderNotes,
  });
  if (error) throw formatSupabaseError(error);
  return data;
}

export async function adminSaveExam(token: string, exam: Partial<Exam>): Promise<string> {
  const { data, error } = await supabase.rpc('rpc_admin_save_exam', {
    p_token: token,
    p_exam: exam,
  });
  if (error) throw formatSupabaseError(error);
  return data as string;
}

export async function adminSaveQuestion(token: string, question: Partial<Question>): Promise<string> {
  const { data, error } = await supabase.rpc('rpc_admin_save_question', {
    p_token: token,
    p_question: question,
  });
  if (error) throw formatSupabaseError(error);
  return data as string;
}

export async function adminDeleteQuestion(token: string, questionId: string): Promise<void> {
  const { error } = await supabase.rpc('rpc_admin_delete_question', {
    p_token: token,
    p_question_id: questionId,
  });
  if (error) throw formatSupabaseError(error);
}

export async function adminSavePosition(
  token: string,
  position: Partial<Position>,
  examLinks: PositionExamLink[]
): Promise<string> {
  const { data, error } = await supabase.rpc('rpc_admin_save_position', {
    p_token: token,
    p_position: position,
    p_exam_links: examLinks,
  });
  if (error) throw formatSupabaseError(error);
  return data as string;
}

export async function adminCreateUser(
  token: string,
  payload: {
    username: string;
    password: string;
    full_name: string;
    role: 'superadmin' | 'reclutador' | 'psicologo';
    email?: string;
  }
): Promise<string> {
  const { data, error } = await supabase.rpc('rpc_admin_create_user', {
    p_token: token,
    p_username: payload.username,
    p_password: payload.password,
    p_full_name: payload.full_name,
    p_role: payload.role,
    p_email: payload.email || null,
  });
  if (error) throw formatSupabaseError(error);
  return data as string;
}

export async function adminChangePassword(
  token: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const { error } = await supabase.rpc('rpc_admin_change_password', {
    p_token: token,
    p_current_password: currentPassword,
    p_new_password: newPassword,
  });
  if (error) throw formatSupabaseError(error);
}

// =========================================================================
// CANDIDATE PORTAL APIs
// =========================================================================

export interface PublicPositionOption {
  id: string;
  code: string;
  title: string;
  department: string;
  description: string;
  passing_score: number;
  exam_count: number;
}

export async function listPublicPositions(): Promise<PublicPositionOption[]> {
  const { data, error } = await supabase.rpc('rpc_list_public_positions');
  if (error) throw formatSupabaseError(error);
  return (data || []) as PublicPositionOption[];
}

export async function candidateLogin(
  accessCode: string,
  identifier: string
): Promise<CandidateSession> {
  const { data, error } = await supabase.rpc('rpc_candidate_login', {
    p_access_code: accessCode,
    p_identifier: identifier,
  });
  if (error) throw formatSupabaseError(error);
  const session = data as CandidateSession;
  storeCandidateCode(session.candidate.access_code);
  return session;
}

export async function candidateRegister(payload: {
  position_id: string;
  full_name: string;
  document_id: string;
  email: string;
  phone: string;
  city?: string;
  years_experience?: string;
}): Promise<CandidateSession> {
  const { data, error } = await supabase.rpc('rpc_candidate_register', {
    p_position_id: payload.position_id,
    p_full_name: payload.full_name,
    p_document_id: payload.document_id,
    p_email: payload.email,
    p_phone: payload.phone,
    p_city: payload.city || null,
    p_years_experience: payload.years_experience || null,
  });
  if (error) throw formatSupabaseError(error);
  const session = data as CandidateSession;
  storeCandidateCode(session.candidate.access_code);
  return session;
}

export async function candidateGetSession(accessCode: string): Promise<CandidateSession> {
  const { data, error } = await supabase.rpc('rpc_candidate_get_session', {
    p_access_code: accessCode,
  });
  if (error) throw formatSupabaseError(error);
  return data as CandidateSession;
}

export async function candidateSaveProgress(
  accessCode: string,
  examId: string,
  answers: ExamAnswerInput[],
  durationSeconds: number,
  tabSwitches: number,
  copyAttempts: number
): Promise<void> {
  const { error } = await supabase.rpc('rpc_candidate_save_progress', {
    p_access_code: accessCode,
    p_exam_id: examId,
    p_answers: answers,
    p_duration_seconds: durationSeconds,
    p_tab_switches: tabSwitches,
    p_copy_attempts: copyAttempts,
  });
  if (error) throw formatSupabaseError(error);
}

export async function candidateSubmitExam(
  accessCode: string,
  examId: string,
  scored: ScoredExamResult,
  telemetry: {
    durationSeconds: number;
    tabSwitches: number;
    copyAttempts: number;
  },
  summary: {
    overallScore: number;
    recommendation: RecommendationLevel;
    integrityFlags: string[];
    allExamsCompleted: boolean;
  }
): Promise<CandidateSession> {
  const { data, error } = await supabase.rpc('rpc_candidate_submit_exam', {
    p_access_code: accessCode,
    p_exam_id: examId,
    p_graded_answers: scored.graded_answers,
    p_duration_seconds: telemetry.durationSeconds,
    p_tab_switches: telemetry.tabSwitches,
    p_copy_attempts: telemetry.copyAttempts,
    p_raw_score: scored.raw_score,
    p_max_score: scored.max_score,
    p_percentage: scored.percentage,
    p_dimension_scores: scored.dimension_scores,
    p_interpretation: scored.interpretation,
    p_manual_review_pending: scored.manual_review_pending,
    p_overall_score: summary.overallScore,
    p_recommendation: summary.recommendation,
    p_integrity_flags: summary.integrityFlags,
    p_all_exams_completed: summary.allExamsCompleted,
  });
  if (error) throw formatSupabaseError(error);
  return data as CandidateSession;
}
