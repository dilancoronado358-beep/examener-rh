import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_EXAMS, SEED_POSITIONS } from '../src/lib/seedData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function sqlStr(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  return `'${val.replace(/'/g, "''")}'`;
}

function sqlJson(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  const json = JSON.stringify(val);
  return `'${json.replace(/'/g, "''")}'::jsonb`;
}

const ddlAndRpcs = `-- ============================================================================
-- SISTEMA INTEGRAL DE EVALUACIONES DE RECURSOS HUMANOS (RRHH)
-- Script SQL Completo para Supabase (Tablas, Seguridad RLS, RPCs y Banco de Preguntas)
-- ============================================================================
-- Instrucciones:
-- 1. Abra su proyecto en Supabase -> SQL Editor -> New query
-- 2. Pegue TODO el contenido de este archivo y haga clic en "RUN"
-- 3. Administrador inicial preconfigurado:
--      Usuario:    Dilan1901
--      Contraseña: Dilan_1997
-- 4. Vacante inicial preconfigurada: Asesora Comercial (9 exámenes / ${SEED_EXAMS.reduce((acc, e) => acc + (e.questions?.length || 0), 0)} preguntas)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. TABLAS PRINCIPALES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.hr_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL DEFAULT 'superadmin' CHECK (role IN ('superadmin', 'reclutador', 'psicologo')),
  email text,
  is_active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hr_admin_sessions (
  token text PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES public.hr_admins(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.positions (
  id text PRIMARY KEY,
  code text UNIQUE NOT NULL,
  title text NOT NULL,
  department text NOT NULL DEFAULT 'Comercial',
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  allow_public_registration boolean NOT NULL DEFAULT true,
  passing_score numeric(5,2) NOT NULL DEFAULT 70,
  ideal_profile jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.exams (
  id text PRIMARY KEY,
  code text UNIQUE NOT NULL,
  title text NOT NULL,
  short_title text NOT NULL,
  category text NOT NULL,
  description text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  duration_minutes integer NOT NULL DEFAULT 15,
  default_weight numeric(5,2) NOT NULL DEFAULT 10,
  passing_score numeric(5,2) NOT NULL DEFAULT 70,
  order_index integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  requires_manual_review boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.questions (
  id text PRIMARY KEY,
  exam_id text NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  order_index integer NOT NULL DEFAULT 1,
  question_type text NOT NULL CHECK (question_type IN ('likert', 'disc_choice', 'multiple_choice', 'situational', 'open_text')),
  prompt text NOT NULL,
  context text,
  dimension text,
  reverse_scored boolean NOT NULL DEFAULT false,
  points numeric(6,2) NOT NULL DEFAULT 1,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  rubric jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.position_exams (
  position_id text NOT NULL REFERENCES public.positions(id) ON DELETE CASCADE,
  exam_id text NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  weight numeric(5,2) NOT NULL DEFAULT 10,
  is_required boolean NOT NULL DEFAULT true,
  order_index integer NOT NULL DEFAULT 1,
  PRIMARY KEY (position_id, exam_id)
);

CREATE TABLE IF NOT EXISTS public.candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  access_code text UNIQUE NOT NULL,
  position_id text NOT NULL REFERENCES public.positions(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  document_id text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL DEFAULT '',
  city text,
  years_experience text,
  status text NOT NULL DEFAULT 'registrada' CHECK (status IN ('registrada','en_evaluacion','completada','preseleccionada','entrevista','contratada','descartada')),
  overall_score numeric(5,2),
  recommendation text NOT NULL DEFAULT 'pendiente' CHECK (recommendation IN ('altamente_recomendada','recomendada','recomendada_con_reservas','no_recomendada','pendiente')),
  integrity_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  admin_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.exam_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES public.candidates(id) ON DELETE CASCADE,
  exam_id text NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'en_progreso' CHECK (status IN ('en_progreso','completado','pendiente_revision')),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  duration_seconds integer NOT NULL DEFAULT 0,
  tab_switches integer NOT NULL DEFAULT 0,
  copy_attempts integer NOT NULL DEFAULT 0,
  raw_score numeric(8,2) NOT NULL DEFAULT 0,
  max_score numeric(8,2) NOT NULL DEFAULT 0,
  percentage numeric(5,2) NOT NULL DEFAULT 0,
  dimension_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  interpretation jsonb,
  manual_review_pending boolean NOT NULL DEFAULT false,
  UNIQUE (candidate_id, exam_id)
);

CREATE TABLE IF NOT EXISTS public.exam_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL REFERENCES public.exam_attempts(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  selected_option_id text,
  likert_value integer,
  disc_most_trait text,
  disc_least_trait text,
  text_answer text,
  auto_score numeric(6,2) NOT NULL DEFAULT 0,
  manual_score numeric(6,2),
  max_points numeric(6,2) NOT NULL DEFAULT 1,
  grader_notes text,
  answered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attempt_id, question_id)
);

-- Índices para rendimiento óptimo
CREATE INDEX IF NOT EXISTS idx_questions_exam_order ON public.questions (exam_id, order_index);
CREATE INDEX IF NOT EXISTS idx_candidates_position ON public.candidates (position_id);
CREATE INDEX IF NOT EXISTS idx_candidates_access_code ON public.candidates (access_code);
CREATE INDEX IF NOT EXISTS idx_candidates_document ON public.candidates (document_id);
CREATE INDEX IF NOT EXISTS idx_attempts_candidate ON public.exam_attempts (candidate_id);
CREATE INDEX IF NOT EXISTS idx_answers_attempt ON public.exam_answers (attempt_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON public.hr_admin_sessions (expires_at);

-- ============================================================================
-- 2. SEGURIDAD ROW LEVEL SECURITY (RLS)
-- ============================================================================
-- Todas las tablas quedan protegidas con RLS sin acceso directo anónimo.
-- Toda interacción pasa por funciones RPC controladas (SECURITY DEFINER).

ALTER TABLE public.hr_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.position_exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_answers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.hr_admins FROM anon, authenticated;
REVOKE ALL ON TABLE public.hr_admin_sessions FROM anon, authenticated;
REVOKE ALL ON TABLE public.positions FROM anon, authenticated;
REVOKE ALL ON TABLE public.exams FROM anon, authenticated;
REVOKE ALL ON TABLE public.questions FROM anon, authenticated;
REVOKE ALL ON TABLE public.position_exams FROM anon, authenticated;
REVOKE ALL ON TABLE public.candidates FROM anon, authenticated;
REVOKE ALL ON TABLE public.exam_attempts FROM anon, authenticated;
REVOKE ALL ON TABLE public.exam_answers FROM anon, authenticated;

-- ============================================================================
-- 3. FUNCIONES INTERNAS Y RPCs DEL SISTEMA
-- ============================================================================

-- Verificación interna de sesión de administrador
CREATE OR REPLACE FUNCTION public.internal_assert_admin(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
BEGIN
  IF p_token IS NULL OR length(trim(p_token)) = 0 THEN
    RAISE EXCEPTION 'Sesión de administrador requerida';
  END IF;

  DELETE FROM public.hr_admin_sessions WHERE expires_at < now();

  SELECT s.admin_id
  INTO v_admin_id
  FROM public.hr_admin_sessions s
  JOIN public.hr_admins a ON a.id = s.admin_id
  WHERE s.token = p_token
    AND s.expires_at > now()
    AND a.is_active = true
  LIMIT 1;

  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Sesión de administrador inválida o expirada';
  END IF;

  RETURN v_admin_id;
END;
$$;

REVOKE ALL ON FUNCTION public.internal_assert_admin(text) FROM PUBLIC, anon, authenticated;

-- Generador de código único de acceso para postulantes (ej: AC-4829)
CREATE OR REPLACE FUNCTION public.internal_generate_access_code(p_prefix text DEFAULT 'EV')
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_code text;
  v_exists boolean;
BEGIN
  LOOP
    v_code := upper(left(regexp_replace(coalesce(p_prefix, 'EV'), '[^A-Za-z]', '', 'g'), 2))
      || '-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 6));
    SELECT EXISTS(SELECT 1 FROM public.candidates WHERE access_code = v_code) INTO v_exists;
    EXIT WHEN NOT v_exists;
  END LOOP;
  RETURN v_code;
END;
$$;

REVOKE ALL ON FUNCTION public.internal_generate_access_code(text) FROM PUBLIC, anon, authenticated;

-- 3.1 Salud del sistema
CREATE OR REPLACE FUNCTION public.rpc_system_health()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  RETURN jsonb_build_object(
    'ok', true,
    'positions_count', (SELECT count(*) FROM public.positions WHERE is_active = true),
    'exams_count', (SELECT count(*) FROM public.exams WHERE is_active = true),
    'questions_count', (SELECT count(*) FROM public.questions),
    'admins_count', (SELECT count(*) FROM public.hr_admins WHERE is_active = true)
  );
END;
$$;

-- 3.2 Inicio de sesión de administrador (valida contraseña encriptada con bcrypt)
CREATE OR REPLACE FUNCTION public.rpc_admin_login(
  p_username text,
  p_password text,
  p_remember_me boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin public.hr_admins%ROWTYPE;
  v_token text;
  v_expires timestamptz;
BEGIN
  SELECT *
  INTO v_admin
  FROM public.hr_admins
  WHERE lower(trim(username)) = lower(trim(p_username))
    AND is_active = true
  LIMIT 1;

  IF v_admin.id IS NULL OR v_admin.password_hash <> crypt(p_password, v_admin.password_hash) THEN
    RAISE EXCEPTION 'Usuario o contraseña incorrectos';
  END IF;

  v_token := encode(gen_random_bytes(32), 'hex');
  v_expires := CASE WHEN p_remember_me THEN now() + interval '7 days' ELSE now() + interval '12 hours' END;

  INSERT INTO public.hr_admin_sessions (token, admin_id, expires_at)
  VALUES (v_token, v_admin.id, v_expires);

  UPDATE public.hr_admins
  SET last_login_at = now()
  WHERE id = v_admin.id;

  RETURN jsonb_build_object(
    'token', v_token,
    'expires_at', v_expires,
    'admin', jsonb_build_object(
      'id', v_admin.id,
      'username', v_admin.username,
      'full_name', v_admin.full_name,
      'role', v_admin.role,
      'email', v_admin.email,
      'is_active', v_admin.is_active,
      'last_login_at', now(),
      'created_at', v_admin.created_at
    )
  );
END;
$$;

-- 3.3 Verificar sesión activa de administrador
CREATE OR REPLACE FUNCTION public.rpc_admin_verify_session(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
  v_admin public.hr_admins%ROWTYPE;
  v_expires timestamptz;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);

  SELECT * INTO v_admin FROM public.hr_admins WHERE id = v_admin_id;
  SELECT expires_at INTO v_expires FROM public.hr_admin_sessions WHERE token = p_token;

  RETURN jsonb_build_object(
    'token', p_token,
    'expires_at', v_expires,
    'admin', jsonb_build_object(
      'id', v_admin.id,
      'username', v_admin.username,
      'full_name', v_admin.full_name,
      'role', v_admin.role,
      'email', v_admin.email,
      'is_active', v_admin.is_active,
      'last_login_at', v_admin.last_login_at,
      'created_at', v_admin.created_at
    )
  );
END;
$$;

-- 3.4 Cerrar sesión de administrador
CREATE OR REPLACE FUNCTION public.rpc_admin_logout(p_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  DELETE FROM public.hr_admin_sessions WHERE token = p_token;
  RETURN true;
END;
$$;

-- 3.5 Obtener todo el paquete de datos del panel administrativo
CREATE OR REPLACE FUNCTION public.rpc_admin_dashboard_data(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);

  RETURN jsonb_build_object(
    'positions', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'code', p.code,
          'title', p.title,
          'department', p.department,
          'description', p.description,
          'is_active', p.is_active,
          'allow_public_registration', p.allow_public_registration,
          'passing_score', p.passing_score,
          'ideal_profile', p.ideal_profile,
          'created_at', p.created_at,
          'position_exams', coalesce((
            SELECT jsonb_agg(
              jsonb_build_object(
                'exam_id', pe.exam_id,
                'weight', pe.weight,
                'is_required', pe.is_required,
                'order_index', pe.order_index
              ) ORDER BY pe.order_index
            )
            FROM public.position_exams pe
            WHERE pe.position_id = p.id
          ), '[]'::jsonb)
        ) ORDER BY p.created_at ASC
      )
      FROM public.positions p
    ), '[]'::jsonb),

    'exams', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', e.id,
          'code', e.code,
          'title', e.title,
          'short_title', e.short_title,
          'category', e.category,
          'description', e.description,
          'instructions', e.instructions,
          'duration_minutes', e.duration_minutes,
          'default_weight', e.default_weight,
          'passing_score', e.passing_score,
          'order_index', e.order_index,
          'is_active', e.is_active,
          'requires_manual_review', e.requires_manual_review,
          'questions', coalesce((
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', q.id,
                'exam_id', q.exam_id,
                'order_index', q.order_index,
                'question_type', q.question_type,
                'prompt', q.prompt,
                'context', q.context,
                'dimension', q.dimension,
                'reverse_scored', q.reverse_scored,
                'points', q.points,
                'options', q.options,
                'rubric', q.rubric
              ) ORDER BY q.order_index ASC
            )
            FROM public.questions q
            WHERE q.exam_id = e.id
          ), '[]'::jsonb)
        ) ORDER BY e.order_index ASC
      )
      FROM public.exams e
    ), '[]'::jsonb),

    'candidates', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'access_code', c.access_code,
          'position_id', c.position_id,
          'position_title', pos.title,
          'full_name', c.full_name,
          'document_id', c.document_id,
          'email', c.email,
          'phone', c.phone,
          'city', c.city,
          'years_experience', c.years_experience,
          'status', c.status,
          'overall_score', c.overall_score,
          'recommendation', c.recommendation,
          'integrity_flags', c.integrity_flags,
          'admin_notes', c.admin_notes,
          'created_at', c.created_at,
          'completed_at', c.completed_at
        ) ORDER BY c.created_at DESC
      )
      FROM public.candidates c
      LEFT JOIN public.positions pos ON pos.id = c.position_id
    ), '[]'::jsonb),

    'attempts', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'candidate_id', a.candidate_id,
          'exam_id', a.exam_id,
          'status', a.status,
          'started_at', a.started_at,
          'completed_at', a.completed_at,
          'duration_seconds', a.duration_seconds,
          'tab_switches', a.tab_switches,
          'copy_attempts', a.copy_attempts,
          'raw_score', a.raw_score,
          'max_score', a.max_score,
          'percentage', a.percentage,
          'dimension_scores', a.dimension_scores,
          'interpretation', a.interpretation,
          'manual_review_pending', a.manual_review_pending,
          'answers', coalesce((
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', ans.id,
                'attempt_id', ans.attempt_id,
                'question_id', ans.question_id,
                'selected_option_id', ans.selected_option_id,
                'likert_value', ans.likert_value,
                'disc_most_trait', ans.disc_most_trait,
                'disc_least_trait', ans.disc_least_trait,
                'text_answer', ans.text_answer,
                'auto_score', ans.auto_score,
                'manual_score', ans.manual_score,
                'max_points', ans.max_points,
                'grader_notes', ans.grader_notes,
                'answered_at', ans.answered_at
              )
            )
            FROM public.exam_answers ans
            WHERE ans.attempt_id = a.id
          ), '[]'::jsonb)
        )
      )
      FROM public.exam_attempts a
    ), '[]'::jsonb),

    'admins', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', ad.id,
          'username', ad.username,
          'full_name', ad.full_name,
          'role', ad.role,
          'email', ad.email,
          'is_active', ad.is_active,
          'last_login_at', ad.last_login_at,
          'created_at', ad.created_at
        ) ORDER BY ad.created_at ASC
      )
      FROM public.hr_admins ad
    ), '[]'::jsonb)
  );
END;
$$;

-- 3.6 Crear postulante / generar código de invitación desde RRHH
CREATE OR REPLACE FUNCTION public.rpc_admin_create_candidate(
  p_token text,
  p_position_id text,
  p_full_name text,
  p_document_id text,
  p_email text,
  p_phone text DEFAULT '',
  p_city text DEFAULT NULL,
  p_years_experience text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
  v_code text;
  v_pos_title text;
  v_cand public.candidates%ROWTYPE;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);

  SELECT title INTO v_pos_title FROM public.positions WHERE id = p_position_id;
  IF v_pos_title IS NULL THEN
    RAISE EXCEPTION 'Vacante no encontrada';
  END IF;

  v_code := public.internal_generate_access_code(v_pos_title);

  INSERT INTO public.candidates (
    access_code, position_id, full_name, document_id, email, phone, city, years_experience
  ) VALUES (
    v_code, p_position_id, trim(p_full_name), trim(p_document_id), trim(lower(p_email)), trim(coalesce(p_phone, '')), p_city, p_years_experience
  )
  RETURNING * INTO v_cand;

  RETURN jsonb_build_object(
    'id', v_cand.id,
    'access_code', v_cand.access_code,
    'position_id', v_cand.position_id,
    'position_title', v_pos_title,
    'full_name', v_cand.full_name,
    'document_id', v_cand.document_id,
    'email', v_cand.email,
    'phone', v_cand.phone,
    'city', v_cand.city,
    'years_experience', v_cand.years_experience,
    'status', v_cand.status,
    'overall_score', v_cand.overall_score,
    'recommendation', v_cand.recommendation,
    'integrity_flags', v_cand.integrity_flags,
    'admin_notes', v_cand.admin_notes,
    'created_at', v_cand.created_at
  );
END;
$$;

-- 3.7 Actualizar estado, notas o puntaje resumido de postulante
CREATE OR REPLACE FUNCTION public.rpc_admin_update_candidate(
  p_token text,
  p_candidate_id uuid,
  p_status text DEFAULT NULL,
  p_admin_notes text DEFAULT NULL,
  p_overall_score numeric DEFAULT NULL,
  p_recommendation text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);

  UPDATE public.candidates
  SET
    status = coalesce(p_status, status),
    admin_notes = CASE WHEN p_admin_notes IS NOT NULL THEN p_admin_notes ELSE admin_notes END,
    overall_score = coalesce(p_overall_score, overall_score),
    recommendation = coalesce(p_recommendation, recommendation)
  WHERE id = p_candidate_id;

  RETURN true;
END;
$$;

-- 3.8 Eliminar postulante
CREATE OR REPLACE FUNCTION public.rpc_admin_delete_candidate(
  p_token text,
  p_candidate_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);
  DELETE FROM public.candidates WHERE id = p_candidate_id;
  RETURN true;
END;
$$;

-- 3.9 Calificar manualmente pregunta abierta (Casos Prácticos) y recalcular intento
CREATE OR REPLACE FUNCTION public.rpc_admin_grade_answer(
  p_token text,
  p_answer_id uuid,
  p_manual_score numeric,
  p_grader_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
  v_attempt_id uuid;
  v_candidate_id uuid;
  v_raw numeric;
  v_max numeric;
  v_pct numeric;
  v_pending boolean;
  v_cand_overall numeric;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);

  UPDATE public.exam_answers
  SET
    manual_score = p_manual_score,
    grader_notes = p_grader_notes
  WHERE id = p_answer_id
  RETURNING attempt_id INTO v_attempt_id;

  IF v_attempt_id IS NULL THEN
    RAISE EXCEPTION 'Respuesta no encontrada';
  END IF;

  SELECT candidate_id INTO v_candidate_id
  FROM public.exam_attempts
  WHERE id = v_attempt_id;

  SELECT
    coalesce(sum(coalesce(ea.manual_score, ea.auto_score)), 0),
    coalesce(sum(ea.max_points), 1),
    bool_or(ea.manual_score IS NULL AND q.question_type = 'open_text')
  INTO v_raw, v_max, v_pending
  FROM public.exam_answers ea
  JOIN public.questions q ON q.id = ea.question_id
  WHERE ea.attempt_id = v_attempt_id;

  v_pct := round((v_raw / greatest(v_max, 1)) * 100);

  UPDATE public.exam_attempts
  SET
    raw_score = v_raw,
    max_score = v_max,
    percentage = v_pct,
    manual_review_pending = coalesce(v_pending, false),
    status = CASE WHEN coalesce(v_pending, false) THEN 'pendiente_revision' ELSE 'completado' END
  WHERE id = v_attempt_id;

  -- Recalcular puntaje ponderado global de la postulante automáticamente
  SELECT
    CASE WHEN coalesce(sum(coalesce(pe.weight, e.default_weight)), 0) > 0
      THEN round(sum(att.percentage * coalesce(pe.weight, e.default_weight)) / sum(coalesce(pe.weight, e.default_weight)))
      ELSE round(avg(att.percentage))
    END
  INTO v_cand_overall
  FROM public.exam_attempts att
  JOIN public.candidates c ON c.id = att.candidate_id
  JOIN public.exams e ON e.id = att.exam_id
  LEFT JOIN public.position_exams pe ON pe.position_id = c.position_id AND pe.exam_id = att.exam_id
  WHERE att.candidate_id = v_candidate_id
    AND att.status IN ('completado', 'pendiente_revision');

  UPDATE public.candidates
  SET overall_score = coalesce(v_cand_overall, overall_score)
  WHERE id = v_candidate_id;

  RETURN jsonb_build_object(
    'attempt_id', v_attempt_id,
    'raw_score', v_raw,
    'max_score', v_max,
    'percentage', v_pct,
    'candidate_overall_score', v_cand_overall,
    'manual_review_pending', coalesce(v_pending, false)
  );
END;
$$;

-- 3.10 Guardar (crear/editar) examen
CREATE OR REPLACE FUNCTION public.rpc_admin_save_exam(
  p_token text,
  p_exam jsonb
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
  v_id text;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);
  v_id := coalesce(nullif(p_exam->>'id', ''), 'exam-' || substr(gen_random_uuid()::text, 1, 8));

  INSERT INTO public.exams (
    id, code, title, short_title, category, description, instructions,
    duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review
  ) VALUES (
    v_id,
    upper(coalesce(nullif(p_exam->>'code', ''), replace(v_id, '-', '_'))),
    p_exam->>'title',
    coalesce(nullif(p_exam->>'short_title', ''), p_exam->>'title'),
    coalesce(nullif(p_exam->>'category', ''), 'ventas'),
    coalesce(p_exam->>'description', ''),
    coalesce(p_exam->>'instructions', ''),
    coalesce((p_exam->>'duration_minutes')::int, 15),
    coalesce((p_exam->>'default_weight')::numeric, 10),
    coalesce((p_exam->>'passing_score')::numeric, 70),
    coalesce((p_exam->>'order_index')::int, 10),
    coalesce((p_exam->>'is_active')::boolean, true),
    coalesce((p_exam->>'requires_manual_review')::boolean, false)
  )
  ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title,
    short_title = EXCLUDED.short_title,
    category = EXCLUDED.category,
    description = EXCLUDED.description,
    instructions = EXCLUDED.instructions,
    duration_minutes = EXCLUDED.duration_minutes,
    default_weight = EXCLUDED.default_weight,
    passing_score = EXCLUDED.passing_score,
    order_index = EXCLUDED.order_index,
    is_active = EXCLUDED.is_active,
    requires_manual_review = EXCLUDED.requires_manual_review;

  RETURN v_id;
END;
$$;

-- 3.11 Guardar (crear/editar) pregunta
CREATE OR REPLACE FUNCTION public.rpc_admin_save_question(
  p_token text,
  p_question jsonb
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
  v_id text;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);
  v_id := coalesce(nullif(p_question->>'id', ''), 'q-' || substr(gen_random_uuid()::text, 1, 8));

  INSERT INTO public.questions (
    id, exam_id, order_index, question_type, prompt, context,
    dimension, reverse_scored, points, options, rubric
  ) VALUES (
    v_id,
    p_question->>'exam_id',
    coalesce((p_question->>'order_index')::int, 1),
    p_question->>'question_type',
    p_question->>'prompt',
    p_question->>'context',
    p_question->>'dimension',
    coalesce((p_question->>'reverse_scored')::boolean, false),
    coalesce((p_question->>'points')::numeric, 1),
    coalesce(p_question->'options', '[]'::jsonb),
    p_question->'rubric'
  )
  ON CONFLICT (id) DO UPDATE SET
    order_index = EXCLUDED.order_index,
    question_type = EXCLUDED.question_type,
    prompt = EXCLUDED.prompt,
    context = EXCLUDED.context,
    dimension = EXCLUDED.dimension,
    reverse_scored = EXCLUDED.reverse_scored,
    points = EXCLUDED.points,
    options = EXCLUDED.options,
    rubric = EXCLUDED.rubric;

  RETURN v_id;
END;
$$;

-- 3.12 Eliminar pregunta
CREATE OR REPLACE FUNCTION public.rpc_admin_delete_question(
  p_token text,
  p_question_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);
  DELETE FROM public.questions WHERE id = p_question_id;
  RETURN true;
END;
$$;

-- 3.13 Guardar vacante (puesto) y su matriz de exámenes y pesos
CREATE OR REPLACE FUNCTION public.rpc_admin_save_position(
  p_token text,
  p_position jsonb,
  p_exam_links jsonb
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
  v_id text;
  v_link jsonb;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);
  v_id := coalesce(nullif(p_position->>'id', ''), 'pos-' || substr(gen_random_uuid()::text, 1, 8));

  INSERT INTO public.positions (
    id, code, title, department, description, is_active,
    allow_public_registration, passing_score, ideal_profile
  ) VALUES (
    v_id,
    upper(coalesce(nullif(p_position->>'code', ''), replace(v_id, '-', '_'))),
    p_position->>'title',
    coalesce(nullif(p_position->>'department', ''), 'General'),
    coalesce(p_position->>'description', ''),
    coalesce((p_position->>'is_active')::boolean, true),
    coalesce((p_position->>'allow_public_registration')::boolean, true),
    coalesce((p_position->>'passing_score')::numeric, 70),
    coalesce(p_position->'ideal_profile', '{}'::jsonb)
  )
  ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title,
    department = EXCLUDED.department,
    description = EXCLUDED.description,
    is_active = EXCLUDED.is_active,
    allow_public_registration = EXCLUDED.allow_public_registration,
    passing_score = EXCLUDED.passing_score,
    ideal_profile = EXCLUDED.ideal_profile;

  IF p_exam_links IS NOT NULL THEN
    DELETE FROM public.position_exams WHERE position_id = v_id;
    FOR v_link IN SELECT * FROM jsonb_array_elements(p_exam_links)
    LOOP
      INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
      VALUES (
        v_id,
        v_link->>'exam_id',
        coalesce((v_link->>'weight')::numeric, 10),
        coalesce((v_link->>'is_required')::boolean, true),
        coalesce((v_link->>'order_index')::int, 1)
      )
      ON CONFLICT (position_id, exam_id) DO UPDATE SET
        weight = EXCLUDED.weight,
        is_required = EXCLUDED.is_required,
        order_index = EXCLUDED.order_index;
    END LOOP;
  END IF;

  RETURN v_id;
END;
$$;

-- 3.14 Crear usuario administrador adicional
CREATE OR REPLACE FUNCTION public.rpc_admin_create_user(
  p_token text,
  p_username text,
  p_password text,
  p_full_name text,
  p_role text DEFAULT 'reclutador',
  p_email text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
  v_new_id uuid;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);

  IF length(trim(p_username)) < 4 THEN
    RAISE EXCEPTION 'El usuario debe tener al menos 4 caracteres';
  END IF;
  IF length(p_password) < 6 THEN
    RAISE EXCEPTION 'La contraseña debe tener al menos 6 caracteres';
  END IF;

  INSERT INTO public.hr_admins (username, password_hash, full_name, role, email)
  VALUES (
    trim(p_username),
    crypt(p_password, gen_salt('bf')),
    trim(p_full_name),
    p_role,
    nullif(trim(coalesce(p_email, '')), '')
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

-- 3.15 Cambiar contraseña del administrador actual
CREATE OR REPLACE FUNCTION public.rpc_admin_change_password(
  p_token text,
  p_current_password text,
  p_new_password text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_admin_id uuid;
  v_hash text;
BEGIN
  v_admin_id := public.internal_assert_admin(p_token);

  SELECT password_hash INTO v_hash FROM public.hr_admins WHERE id = v_admin_id;
  IF v_hash <> crypt(p_current_password, v_hash) THEN
    RAISE EXCEPTION 'La contraseña actual no coincide';
  END IF;
  IF length(p_new_password) < 6 THEN
    RAISE EXCEPTION 'La nueva contraseña debe tener al menos 6 caracteres';
  END IF;

  UPDATE public.hr_admins
  SET password_hash = crypt(p_new_password, gen_salt('bf'))
  WHERE id = v_admin_id;

  RETURN true;
END;
$$;

-- ============================================================================
-- 4. RPCs PARA EL PORTAL DE POSTULANTES
-- ============================================================================

-- 4.1 Listar vacantes abiertas para registro directo
CREATE OR REPLACE FUNCTION public.rpc_list_public_positions()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  RETURN coalesce((
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'code', p.code,
        'title', p.title,
        'department', p.department,
        'description', p.description,
        'passing_score', p.passing_score,
        'exam_count', (SELECT count(*) FROM public.position_exams pe WHERE pe.position_id = p.id)
      ) ORDER BY p.created_at ASC
    )
    FROM public.positions p
    WHERE p.is_active = true AND p.allow_public_registration = true
  ), '[]'::jsonb);
END;
$$;

-- 4.2 Obtener sesión completa de una postulante (vacante, exámenes asignados, intentos y respuestas)
CREATE OR REPLACE FUNCTION public.rpc_candidate_get_session(p_access_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_cand public.candidates%ROWTYPE;
  v_pos public.positions%ROWTYPE;
BEGIN
  SELECT * INTO v_cand
  FROM public.candidates
  WHERE upper(trim(access_code)) = upper(trim(p_access_code))
  LIMIT 1;

  IF v_cand.id IS NULL THEN
    RAISE EXCEPTION 'Código de evaluación no encontrado';
  END IF;

  SELECT * INTO v_pos FROM public.positions WHERE id = v_cand.position_id;

  RETURN jsonb_build_object(
    'candidate', jsonb_build_object(
      'id', v_cand.id,
      'access_code', v_cand.access_code,
      'position_id', v_cand.position_id,
      'position_title', v_pos.title,
      'full_name', v_cand.full_name,
      'document_id', v_cand.document_id,
      'email', v_cand.email,
      'phone', v_cand.phone,
      'city', v_cand.city,
      'years_experience', v_cand.years_experience,
      'status', v_cand.status,
      'overall_score', v_cand.overall_score,
      'recommendation', v_cand.recommendation,
      'integrity_flags', v_cand.integrity_flags,
      'created_at', v_cand.created_at,
      'completed_at', v_cand.completed_at
    ),
    'position', jsonb_build_object(
      'id', v_pos.id,
      'code', v_pos.code,
      'title', v_pos.title,
      'department', v_pos.department,
      'description', v_pos.description,
      'is_active', v_pos.is_active,
      'allow_public_registration', v_pos.allow_public_registration,
      'passing_score', v_pos.passing_score,
      'ideal_profile', v_pos.ideal_profile,
      'position_exams', coalesce((
        SELECT jsonb_agg(
          jsonb_build_object(
            'exam_id', pe.exam_id,
            'weight', pe.weight,
            'is_required', pe.is_required,
            'order_index', pe.order_index
          ) ORDER BY pe.order_index ASC
        )
        FROM public.position_exams pe
        WHERE pe.position_id = v_pos.id
      ), '[]'::jsonb)
    ),
    'exams', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', e.id,
          'code', e.code,
          'title', e.title,
          'short_title', e.short_title,
          'category', e.category,
          'description', e.description,
          'instructions', e.instructions,
          'duration_minutes', e.duration_minutes,
          'default_weight', pe.weight,
          'passing_score', e.passing_score,
          'order_index', pe.order_index,
          'is_active', e.is_active,
          'requires_manual_review', e.requires_manual_review,
          'questions', coalesce((
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', q.id,
                'exam_id', q.exam_id,
                'order_index', q.order_index,
                'question_type', q.question_type,
                'prompt', q.prompt,
                'context', q.context,
                'dimension', q.dimension,
                'reverse_scored', q.reverse_scored,
                'points', q.points,
                'options', q.options,
                'rubric', q.rubric
              ) ORDER BY q.order_index ASC
            )
            FROM public.questions q
            WHERE q.exam_id = e.id
          ), '[]'::jsonb)
        ) ORDER BY pe.order_index ASC
      )
      FROM public.position_exams pe
      JOIN public.exams e ON e.id = pe.exam_id
      WHERE pe.position_id = v_pos.id AND e.is_active = true
    ), '[]'::jsonb),
    'attempts', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'candidate_id', a.candidate_id,
          'exam_id', a.exam_id,
          'status', a.status,
          'started_at', a.started_at,
          'completed_at', a.completed_at,
          'duration_seconds', a.duration_seconds,
          'tab_switches', a.tab_switches,
          'copy_attempts', a.copy_attempts,
          'raw_score', a.raw_score,
          'max_score', a.max_score,
          'percentage', a.percentage,
          'dimension_scores', a.dimension_scores,
          'interpretation', a.interpretation,
          'manual_review_pending', a.manual_review_pending,
          'answers', coalesce((
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', ans.id,
                'question_id', ans.question_id,
                'selected_option_id', ans.selected_option_id,
                'likert_value', ans.likert_value,
                'disc_most_trait', ans.disc_most_trait,
                'disc_least_trait', ans.disc_least_trait,
                'text_answer', ans.text_answer,
                'auto_score', ans.auto_score,
                'manual_score', ans.manual_score,
                'max_points', ans.max_points
              )
            )
            FROM public.exam_answers ans
            WHERE ans.attempt_id = a.id
          ), '[]'::jsonb)
        )
      )
      FROM public.exam_attempts a
      WHERE a.candidate_id = v_cand.id
    ), '[]'::jsonb)
  );
END;
$$;

-- 4.3 Ingreso de postulante con código de invitación + documento o correo
CREATE OR REPLACE FUNCTION public.rpc_candidate_login(
  p_access_code text,
  p_identifier text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_cand public.candidates%ROWTYPE;
BEGIN
  SELECT * INTO v_cand
  FROM public.candidates
  WHERE upper(trim(access_code)) = upper(trim(p_access_code))
  LIMIT 1;

  IF v_cand.id IS NULL THEN
    RAISE EXCEPTION 'Código de evaluación no válido. Verifica el código enviado por RRHH.';
  END IF;

  IF lower(trim(p_identifier)) <> lower(trim(v_cand.document_id))
     AND lower(trim(p_identifier)) <> lower(trim(v_cand.email)) THEN
    RAISE EXCEPTION 'El documento de identidad o correo no coincide con el código ingresado.';
  END IF;

  RETURN public.rpc_candidate_get_session(v_cand.access_code);
END;
$$;

-- 4.4 Registro directo de postulante en vacante abierta (o retoma evaluación existente)
CREATE OR REPLACE FUNCTION public.rpc_candidate_register(
  p_position_id text,
  p_full_name text,
  p_document_id text,
  p_email text,
  p_phone text DEFAULT '',
  p_city text DEFAULT NULL,
  p_years_experience text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_pos public.positions%ROWTYPE;
  v_existing public.candidates%ROWTYPE;
  v_code text;
BEGIN
  SELECT * INTO v_pos
  FROM public.positions
  WHERE id = p_position_id AND is_active = true AND allow_public_registration = true;

  IF v_pos.id IS NULL THEN
    RAISE EXCEPTION 'La vacante seleccionada no está disponible para registro público.';
  END IF;

  -- Si la postulante ya se registró con el mismo documento en esta vacante, retoma su sesión
  SELECT * INTO v_existing
  FROM public.candidates
  WHERE position_id = p_position_id
    AND lower(trim(document_id)) = lower(trim(p_document_id))
  LIMIT 1;

  IF v_existing.id IS NOT NULL THEN
    RETURN public.rpc_candidate_get_session(v_existing.access_code);
  END IF;

  v_code := public.internal_generate_access_code(v_pos.title);

  INSERT INTO public.candidates (
    access_code, position_id, full_name, document_id, email, phone, city, years_experience
  ) VALUES (
    v_code,
    p_position_id,
    trim(p_full_name),
    trim(p_document_id),
    trim(lower(p_email)),
    trim(coalesce(p_phone, '')),
    nullif(trim(coalesce(p_city, '')), ''),
    nullif(trim(coalesce(p_years_experience, '')), '')
  );

  RETURN public.rpc_candidate_get_session(v_code);
END;
$$;

-- 4.5 Autoguardado de progreso de examen en curso
CREATE OR REPLACE FUNCTION public.rpc_candidate_save_progress(
  p_access_code text,
  p_exam_id text,
  p_answers jsonb,
  p_duration_seconds integer DEFAULT 0,
  p_tab_switches integer DEFAULT 0,
  p_copy_attempts integer DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_cand_id uuid;
  v_attempt_id uuid;
  v_item jsonb;
BEGIN
  SELECT id INTO v_cand_id
  FROM public.candidates
  WHERE upper(trim(access_code)) = upper(trim(p_access_code));

  IF v_cand_id IS NULL THEN
    RAISE EXCEPTION 'Postulante no encontrada';
  END IF;

  INSERT INTO public.exam_attempts (
    candidate_id, exam_id, status, duration_seconds, tab_switches, copy_attempts
  ) VALUES (
    v_cand_id, p_exam_id, 'en_progreso', p_duration_seconds, p_tab_switches, p_copy_attempts
  )
  ON CONFLICT (candidate_id, exam_id) DO UPDATE SET
    duration_seconds = GREATEST(public.exam_attempts.duration_seconds, EXCLUDED.duration_seconds),
    tab_switches = GREATEST(public.exam_attempts.tab_switches, EXCLUDED.tab_switches),
    copy_attempts = GREATEST(public.exam_attempts.copy_attempts, EXCLUDED.copy_attempts)
  WHERE public.exam_attempts.status = 'en_progreso'
  RETURNING id INTO v_attempt_id;

  IF v_attempt_id IS NULL THEN
    SELECT id INTO v_attempt_id
    FROM public.exam_attempts
    WHERE candidate_id = v_cand_id AND exam_id = p_exam_id;
    RETURN v_attempt_id;
  END IF;

  UPDATE public.candidates
  SET status = CASE WHEN status = 'registrada' THEN 'en_evaluacion' ELSE status END
  WHERE id = v_cand_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
  LOOP
    INSERT INTO public.exam_answers (
      attempt_id, question_id, selected_option_id, likert_value,
      disc_most_trait, disc_least_trait, text_answer
    ) VALUES (
      v_attempt_id,
      v_item->>'question_id',
      v_item->>'selected_option_id',
      nullif(v_item->>'likert_value', '')::int,
      v_item->>'disc_most_trait',
      v_item->>'disc_least_trait',
      v_item->>'text_answer'
    )
    ON CONFLICT (attempt_id, question_id) DO UPDATE SET
      selected_option_id = EXCLUDED.selected_option_id,
      likert_value = EXCLUDED.likert_value,
      disc_most_trait = EXCLUDED.disc_most_trait,
      disc_least_trait = EXCLUDED.disc_least_trait,
      text_answer = EXCLUDED.text_answer,
      answered_at = now();
  END LOOP;

  RETURN v_attempt_id;
END;
$$;

-- 4.6 Envío definitivo de un examen y actualización integral del expediente
CREATE OR REPLACE FUNCTION public.rpc_candidate_submit_exam(
  p_access_code text,
  p_exam_id text,
  p_graded_answers jsonb,
  p_duration_seconds integer,
  p_tab_switches integer,
  p_copy_attempts integer,
  p_raw_score numeric,
  p_max_score numeric,
  p_percentage numeric,
  p_dimension_scores jsonb,
  p_interpretation jsonb,
  p_manual_review_pending boolean,
  p_overall_score numeric,
  p_recommendation text,
  p_integrity_flags jsonb,
  p_all_exams_completed boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_cand_id uuid;
  v_attempt_id uuid;
  v_item jsonb;
  v_attempt_status text;
BEGIN
  SELECT id INTO v_cand_id
  FROM public.candidates
  WHERE upper(trim(access_code)) = upper(trim(p_access_code));

  IF v_cand_id IS NULL THEN
    RAISE EXCEPTION 'Postulante no encontrada';
  END IF;

  v_attempt_status := CASE WHEN p_manual_review_pending THEN 'pendiente_revision' ELSE 'completado' END;

  INSERT INTO public.exam_attempts (
    candidate_id, exam_id, status, completed_at, duration_seconds, tab_switches, copy_attempts,
    raw_score, max_score, percentage, dimension_scores, interpretation, manual_review_pending
  ) VALUES (
    v_cand_id, p_exam_id, v_attempt_status, now(), p_duration_seconds, p_tab_switches, p_copy_attempts,
    p_raw_score, p_max_score, p_percentage, coalesce(p_dimension_scores, '{}'::jsonb),
    p_interpretation, p_manual_review_pending
  )
  ON CONFLICT (candidate_id, exam_id) DO UPDATE SET
    status = EXCLUDED.status,
    completed_at = now(),
    duration_seconds = EXCLUDED.duration_seconds,
    tab_switches = EXCLUDED.tab_switches,
    copy_attempts = EXCLUDED.copy_attempts,
    raw_score = EXCLUDED.raw_score,
    max_score = EXCLUDED.max_score,
    percentage = EXCLUDED.percentage,
    dimension_scores = EXCLUDED.dimension_scores,
    interpretation = EXCLUDED.interpretation,
    manual_review_pending = EXCLUDED.manual_review_pending
  RETURNING id INTO v_attempt_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p_graded_answers, '[]'::jsonb))
  LOOP
    INSERT INTO public.exam_answers (
      attempt_id, question_id, selected_option_id, likert_value,
      disc_most_trait, disc_least_trait, text_answer, auto_score, max_points
    ) VALUES (
      v_attempt_id,
      v_item->>'question_id',
      v_item->>'selected_option_id',
      nullif(v_item->>'likert_value', '')::int,
      v_item->>'disc_most_trait',
      v_item->>'disc_least_trait',
      v_item->>'text_answer',
      coalesce((v_item->>'auto_score')::numeric, 0),
      coalesce((v_item->>'max_points')::numeric, 1)
    )
    ON CONFLICT (attempt_id, question_id) DO UPDATE SET
      selected_option_id = EXCLUDED.selected_option_id,
      likert_value = EXCLUDED.likert_value,
      disc_most_trait = EXCLUDED.disc_most_trait,
      disc_least_trait = EXCLUDED.disc_least_trait,
      text_answer = EXCLUDED.text_answer,
      auto_score = EXCLUDED.auto_score,
      max_points = EXCLUDED.max_points,
      answered_at = now();
  END LOOP;

  UPDATE public.candidates
  SET
    overall_score = p_overall_score,
    recommendation = coalesce(nullif(p_recommendation, ''), recommendation),
    integrity_flags = coalesce(p_integrity_flags, '[]'::jsonb),
    status = CASE
      WHEN status IN ('preseleccionada', 'entrevista', 'contratada', 'descartada') THEN status
      WHEN p_all_exams_completed THEN 'completada'
      ELSE 'en_evaluacion'
    END,
    completed_at = CASE WHEN p_all_exams_completed THEN coalesce(completed_at, now()) ELSE completed_at END
  WHERE id = v_cand_id;

  RETURN public.rpc_candidate_get_session(p_access_code);
END;
$$;

-- Permisos de ejecución para la Publishable Key (anon / authenticated)
GRANT EXECUTE ON FUNCTION public.rpc_system_health() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_login(text, text, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_verify_session(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_logout(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_dashboard_data(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_candidate(text, text, text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_update_candidate(text, uuid, text, text, numeric, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_delete_candidate(text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_grade_answer(text, uuid, numeric, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_save_exam(text, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_save_question(text, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_delete_question(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_save_position(text, jsonb, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_user(text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_change_password(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_list_public_positions() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_candidate_get_session(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_candidate_login(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_candidate_register(text, text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_candidate_save_progress(text, text, jsonb, integer, integer, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_candidate_submit_exam(text, text, jsonb, integer, integer, integer, numeric, numeric, numeric, jsonb, jsonb, boolean, numeric, text, jsonb, boolean) TO anon, authenticated;

-- ============================================================================
-- 5. DATOS INICIALES (ADMINISTRADOR, VACANTE ASESORA COMERCIAL Y EXÁMENES)
-- ============================================================================

-- Administrador Principal: Dilan1901 / Dilan_1997 (contraseña encriptada con bcrypt)
DO $$
BEGIN
  PERFORM set_config('search_path', 'public, extensions', true);
  INSERT INTO public.hr_admins (username, password_hash, full_name, role, email, is_active)
  VALUES (
    'Dilan1901',
    crypt('Dilan_1997', gen_salt('bf')),
    'Dilan — Administrador RRHH',
    'superadmin',
    'admin@rrhh-seleccion.com',
    true
  )
  ON CONFLICT (username) DO UPDATE SET
    password_hash = EXCLUDED.password_hash,
    is_active = true;
END;
$$;
`;

const cleanHeader = ddlAndRpcs;

const seedLines: string[] = [];

seedLines.push('\n-- Vacante inicial: Asesora Comercial');
for (const pos of SEED_POSITIONS) {
  seedLines.push(
    `INSERT INTO public.positions (id, code, title, department, description, is_active, allow_public_registration, passing_score, ideal_profile)
VALUES (
  ${sqlStr(pos.id)},
  ${sqlStr(pos.code)},
  ${sqlStr(pos.title)},
  ${sqlStr(pos.department)},
  ${sqlStr(pos.description)},
  ${pos.is_active},
  ${pos.allow_public_registration},
  ${pos.passing_score},
  ${sqlJson(pos.ideal_profile)}
)
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  department = EXCLUDED.department,
  description = EXCLUDED.description,
  passing_score = EXCLUDED.passing_score,
  ideal_profile = EXCLUDED.ideal_profile;`
  );
}

seedLines.push('\n-- Batería completa de 9 exámenes psicométricos, psicológicos, cognitivos y comerciales');
for (const exam of SEED_EXAMS) {
  seedLines.push(
    `INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  ${sqlStr(exam.id)},
  ${sqlStr(exam.code)},
  ${sqlStr(exam.title)},
  ${sqlStr(exam.short_title)},
  ${sqlStr(exam.category)},
  ${sqlStr(exam.description)},
  ${sqlStr(exam.instructions)},
  ${exam.duration_minutes},
  ${exam.default_weight},
  ${exam.passing_score},
  ${exam.order_index},
  ${exam.is_active},
  ${exam.requires_manual_review}
)
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  short_title = EXCLUDED.short_title,
  category = EXCLUDED.category,
  description = EXCLUDED.description,
  instructions = EXCLUDED.instructions,
  duration_minutes = EXCLUDED.duration_minutes,
  default_weight = EXCLUDED.default_weight,
  passing_score = EXCLUDED.passing_score,
  order_index = EXCLUDED.order_index,
  requires_manual_review = EXCLUDED.requires_manual_review;`
  );
}

seedLines.push('\n-- Vinculación ponderada de exámenes a la vacante Asesora Comercial (Total = 100%)');
for (const pos of SEED_POSITIONS) {
  for (const link of pos.position_exams || []) {
    seedLines.push(
      `INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES (${sqlStr(pos.id)}, ${sqlStr(link.exam_id)}, ${link.weight}, ${link.is_required}, ${link.order_index})
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;`
    );
  }
}

let totalQuestions = 0;
seedLines.push('\n-- Banco completo de preguntas de todos los tipos de exámenes');
for (const exam of SEED_EXAMS) {
  seedLines.push(`\n-- >>> ${exam.title} (${exam.questions?.length || 0} preguntas)`);
  for (const q of exam.questions || []) {
    totalQuestions += 1;
    seedLines.push(
      `INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  ${sqlStr(q.id)},
  ${sqlStr(exam.id)},
  ${q.order_index},
  ${sqlStr(q.question_type)},
  ${sqlStr(q.prompt)},
  ${sqlStr(q.context ?? null)},
  ${sqlStr(q.dimension ?? null)},
  ${q.reverse_scored ? 'true' : 'false'},
  ${q.points},
  ${sqlJson(q.options ?? [])},
  ${sqlJson(q.rubric ?? null)}
)
ON CONFLICT (id) DO UPDATE SET
  order_index = EXCLUDED.order_index,
  question_type = EXCLUDED.question_type,
  prompt = EXCLUDED.prompt,
  context = EXCLUDED.context,
  dimension = EXCLUDED.dimension,
  reverse_scored = EXCLUDED.reverse_scored,
  points = EXCLUDED.points,
  options = EXCLUDED.options,
  rubric = EXCLUDED.rubric;`
    );
  }
}

seedLines.push(`
-- Verificación final
SELECT
  (SELECT count(*) FROM public.hr_admins) AS administradores,
  (SELECT count(*) FROM public.positions) AS vacantes,
  (SELECT count(*) FROM public.exams) AS examenes,
  (SELECT count(*) FROM public.questions) AS preguntas_cargadas;
`);

const fullSql = `${cleanHeader}\n${seedLines.join('\n')}`;

const outDir = path.join(rootDir, 'supabase');
fs.mkdirSync(outDir, { recursive: true });
const outSqlPath = path.join(outDir, 'schema.sql');
fs.writeFileSync(outSqlPath, fullSql, 'utf8');

const publicDir = path.join(rootDir, 'public');
fs.mkdirSync(publicDir, { recursive: true });
fs.writeFileSync(path.join(publicDir, 'schema.sql'), fullSql, 'utf8');

console.log(
  `Generated supabase/schema.sql and public/schema.sql! Exams: ${SEED_EXAMS.length}, Questions: ${totalQuestions}, Bytes: ${Buffer.byteLength(fullSql, 'utf8')}`
);
