-- ============================================================================
-- SISTEMA INTEGRAL DE EVALUACIONES DE RECURSOS HUMANOS (RRHH)
-- Script SQL Completo para Supabase (Tablas, Seguridad RLS, RPCs y Banco de Preguntas)
-- ============================================================================
-- Instrucciones:
-- 1. Abra su proyecto en Supabase -> SQL Editor -> New query
-- 2. Pegue TODO el contenido de este archivo y haga clic en "RUN"
-- 3. Administrador inicial preconfigurado:
--      Usuario:    Dilan1901
--      Contraseña: Dilan_1997
-- 4. Vacante inicial preconfigurada: Asesora Comercial (9 exámenes / 126 preguntas)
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


-- Vacante inicial: Asesora Comercial
INSERT INTO public.positions (id, code, title, department, description, is_active, allow_public_registration, passing_score, ideal_profile)
VALUES (
  'pos-asesora-comercial',
  'ASESORA_COMERCIAL',
  'Asesora Comercial',
  'Dirección Comercial y Ventas',
  'Batería integral de evaluación psicológica, conductual, cognitiva, numérica, ética y de competencias comerciales diseñada para seleccionar Asesoras Comerciales de alto rendimiento.',
  true,
  true,
  70,
  '{"personalidad":82,"disc":80,"inteligencia_emocional":84,"cognitivo":72,"calculo":75,"ventas":88,"atencion_cliente":86,"etica":92,"practico":82}'::jsonb
)
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  department = EXCLUDED.department,
  description = EXCLUDED.description,
  passing_score = EXCLUDED.passing_score,
  ideal_profile = EXCLUDED.ideal_profile;

-- Batería completa de 9 exámenes psicométricos, psicológicos, cognitivos y comerciales
INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  'exam-big-five',
  'PERSONALIDAD_BIG_FIVE',
  'Evaluación Psicológica de Personalidad (Big Five Comercial)',
  'Personalidad (Big Five)',
  'personalidad',
  'Evalúa los cinco grandes rasgos de personalidad laboral (Extraversión, Amabilidad, Responsabilidad, Estabilidad Emocional y Apertura) junto con una escala de sinceridad y consistencia psicológica.',
  'Lea atentamente cada afirmación e indique qué tanto se identifica con ella en su vida laboral y cotidiana. No existen respuestas "buenas" o "malas"; responda con total sinceridad y espontaneidad.',
  15,
  15,
  65,
  1,
  true,
  false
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
  requires_manual_review = EXCLUDED.requires_manual_review;
INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  'exam-disc',
  'PERFIL_DISC',
  'Test de Perfil Conductual DISC (Estilo Comercial)',
  'Perfil DISC',
  'disc',
  'Identifica el estilo conductual predominante en el entorno laboral (Dominancia, Influencia, Estabilidad y Cumplimiento) y su nivel de ajuste al perfil de Asesora Comercial.',
  'En cada grupo de cuatro descripciones laborales, seleccione UNA opción que MÁS la describa (botón "MÁS") y UNA opción diferente que MENOS la describa (botón "MENOS").',
  12,
  10,
  60,
  2,
  true,
  false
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
  requires_manual_review = EXCLUDED.requires_manual_review;
INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  'exam-ie',
  'INTELIGENCIA_EMOCIONAL',
  'Test de Inteligencia Emocional y Resiliencia Comercial',
  'Inteligencia Emocional',
  'inteligencia_emocional',
  'Mide los 5 pilares de la inteligencia emocional aplicada al trabajo comercial: autoconocimiento, autorregulación, automotivación/resiliencia, empatía y habilidades sociales.',
  'Indique con qué frecuencia o grado de acuerdo reflejan las siguientes afirmaciones su comportamiento real en situaciones laborales desafiantes.',
  12,
  10,
  70,
  3,
  true,
  false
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
  requires_manual_review = EXCLUDED.requires_manual_review;
INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  'exam-cognitivo',
  'RAZONAMIENTO_COGNITIVO',
  'Test Psicotécnico de Razonamiento Lógico, Verbal y Atención al Detalle',
  'Psicotécnico Cognitivo',
  'cognitivo',
  'Evalúa la agilidad mental, pensamiento lógico-deductivo, comprensión lectora, redacción ortográfica corporativa, priorización y precisión en verificación de datos.',
  'Cada pregunta tiene UNA ÚNICA respuesta correcta. Administre bien su tiempo; si duda en una pregunta, puede marcarla y continuar con las siguientes.',
  18,
  8,
  65,
  4,
  true,
  false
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
  requires_manual_review = EXCLUDED.requires_manual_review;
INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  'exam-calculo',
  'CALCULO_COMERCIAL',
  'Evaluación de Cálculo Comercial, Descuentos y Metas de Venta',
  'Cálculo Comercial',
  'calculo',
  'Evalúa el dominio práctico de porcentajes, descuentos simples y sucesivos, impuestos (IVA), márgenes, comisiones, cuotas mensuales y metas comerciales.',
  'Resuelva cada ejercicio comercial y elija la respuesta exacta. Puede utilizar lápiz y papel para sus cálculos.',
  15,
  10,
  65,
  5,
  true,
  false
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
  requires_manual_review = EXCLUDED.requires_manual_review;
INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  'exam-ventas',
  'VENTAS_NEGOCIACION',
  'Evaluación de Ventas Consultivas, Negociación y Manejo de Objeciones',
  'Ventas y Negociación',
  'ventas',
  'Evalúa el criterio comercial real en prospección, calificación de clientes, diagnóstico de necesidades, manejo de objeciones de precio y tiempo, técnicas de cierre, venta cruzada y seguimiento.',
  'Analice cada escenario comercial real y seleccione la respuesta que usted considera más efectiva profesionalmente para avanzar o cerrar la venta.',
  18,
  20,
  70,
  6,
  true,
  false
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
  requires_manual_review = EXCLUDED.requires_manual_review;
INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  'exam-atencion',
  'ATENCION_CLIENTE',
  'Evaluación de Atención al Cliente, Experiencia (CX) y Comunicación',
  'Atención al Cliente',
  'atencion_cliente',
  'Evalúa el manejo de reclamos y clientes molestos, comunicación efectiva multicanal (WhatsApp, teléfono, correo y presencial), lenguaje positivo, escucha activa y fidelización postventa.',
  'Seleccione la respuesta que garantiza la mejor experiencia para el cliente mientras protege los intereses y la imagen de la empresa.',
  12,
  10,
  70,
  7,
  true,
  false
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
  requires_manual_review = EXCLUDED.requires_manual_review;
INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  'exam-etica',
  'ETICA_INTEGRIDAD',
  'Evaluación de Ética Profesional, Integridad y Confiabilidad',
  'Ética e Integridad',
  'etica',
  'Evalúa la honestidad comercial, manejo de información confidencial, veracidad ante el cliente, cumplimiento de políticas internas y valores corporativos. Incluye detección automática de alertas de riesgo.',
  'Lea cada dilema laboral y seleccione la opción que mejor representa cómo actuaría usted realmente en esa situación.',
  10,
  10,
  75,
  8,
  true,
  false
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
  requires_manual_review = EXCLUDED.requires_manual_review;
INSERT INTO public.exams (id, code, title, short_title, category, description, instructions, duration_minutes, default_weight, passing_score, order_index, is_active, requires_manual_review)
VALUES (
  'exam-practico',
  'CASOS_PRACTICOS',
  'Evaluación Práctica de Casos Comerciales y Redacción (Roleplay)',
  'Casos Prácticos',
  'practico',
  'Evalúa la capacidad real de redacción, ortografía, persuasión escrita, manejo práctico de objeciones y criterio comercial en respuestas abiertas evaluables por RRHH.',
  'Redacte sus respuestas exactamente como se dirigiría a un cliente real o a su equipo de liderazgo. Se evaluará claridad, ortografía, empatía, estructura persuasiva y enfoque a resultados.',
  15,
  7,
  70,
  9,
  true,
  true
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
  requires_manual_review = EXCLUDED.requires_manual_review;

-- Vinculación ponderada de exámenes a la vacante Asesora Comercial (Total = 100%)
INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES ('pos-asesora-comercial', 'exam-big-five', 15, true, 1)
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;
INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES ('pos-asesora-comercial', 'exam-disc', 10, true, 2)
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;
INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES ('pos-asesora-comercial', 'exam-ie', 10, true, 3)
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;
INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES ('pos-asesora-comercial', 'exam-cognitivo', 8, true, 4)
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;
INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES ('pos-asesora-comercial', 'exam-calculo', 10, true, 5)
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;
INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES ('pos-asesora-comercial', 'exam-ventas', 20, true, 6)
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;
INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES ('pos-asesora-comercial', 'exam-atencion', 10, true, 7)
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;
INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES ('pos-asesora-comercial', 'exam-etica', 10, true, 8)
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;
INSERT INTO public.position_exams (position_id, exam_id, weight, is_required, order_index)
VALUES ('pos-asesora-comercial', 'exam-practico', 7, true, 9)
ON CONFLICT (position_id, exam_id) DO UPDATE SET
  weight = EXCLUDED.weight,
  is_required = EXCLUDED.is_required,
  order_index = EXCLUDED.order_index;

-- Banco completo de preguntas de todos los tipos de exámenes

-- >>> Evaluación Psicológica de Personalidad (Big Five Comercial) (24 preguntas)
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-01',
  'exam-big-five',
  1,
  'likert',
  'Inicio conversaciones con personas desconocidas con facilidad y entusiasmo, incluso en entornos nuevos.',
  NULL,
  'Extraversion',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-02',
  'exam-big-five',
  2,
  'likert',
  'Interactuar con muchos clientes durante el día me recarga de energía en lugar de agotarme.',
  NULL,
  'Extraversion',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-03',
  'exam-big-five',
  3,
  'likert',
  'Prefiero trabajar aislada y evitar llamadas o reuniones comerciales siempre que sea posible.',
  NULL,
  'Extraversion',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-04',
  'exam-big-five',
  4,
  'likert',
  'Me siento cómoda presentando propuestas o defendiendo una oferta frente a clientes exigentes.',
  NULL,
  'Extraversion',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-05',
  'exam-big-five',
  5,
  'likert',
  'Escucho con genuino interés las preocupaciones de otras personas antes de ofrecer mi opinión o solución.',
  NULL,
  'Amabilidad',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-06',
  'exam-big-five',
  6,
  'likert',
  'Suelo adaptarme al tono y ritmo de comunicación de cada persona para generar confianza rápidamente.',
  NULL,
  'Amabilidad',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-07',
  'exam-big-five',
  7,
  'likert',
  'Cuando un cliente hace preguntas repetitivas o básicas, pierdo la paciencia con facilidad.',
  NULL,
  'Amabilidad',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-08',
  'exam-big-five',
  8,
  'likert',
  'Disfruto colaborar con mis compañeras de equipo y compartir estrategias que ayuden a lograr la meta grupal.',
  NULL,
  'Amabilidad',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-09',
  'exam-big-five',
  9,
  'likert',
  'Organizo mi agenda diaria, registro mis seguimientos y cumplo los horarios acordados sin necesidad de supervisión constante.',
  NULL,
  'Responsabilidad',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-10',
  'exam-big-five',
  10,
  'likert',
  'Cuando me propongo alcanzar una meta mensual de resultados, planifico acciones diarias concretas hasta lograrla.',
  NULL,
  'Responsabilidad',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-11',
  'exam-big-five',
  11,
  'likert',
  'Con frecuencia dejo las tareas administrativas, reportes o actualizaciones de clientes para el último momento.',
  NULL,
  'Responsabilidad',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-12',
  'exam-big-five',
  12,
  'likert',
  'Verifico cuidadosamente precios, condiciones y datos antes de enviar una cotización o confirmar un pedido.',
  NULL,
  'Responsabilidad',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-13',
  'exam-big-five',
  13,
  'likert',
  'Cuando recibo varios rechazos seguidos de clientes, mantengo el ánimo firme y continúo contactando nuevos prospectos.',
  NULL,
  'Estabilidad Emocional',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-14',
  'exam-big-five',
  14,
  'likert',
  'Las críticas o comentarios duros de un cliente me afectan emocionalmente durante todo el resto de la jornada.',
  NULL,
  'Estabilidad Emocional',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-15',
  'exam-big-five',
  15,
  'likert',
  'Bajo presión de cierre de mes logro mantener la calma, pensar con claridad y priorizar mis gestiones.',
  NULL,
  'Estabilidad Emocional',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-16',
  'exam-big-five',
  16,
  'likert',
  'Suelo sentirme abrumada o bloqueada cuando tengo que atender múltiples clientes y pendientes a la vez.',
  NULL,
  'Estabilidad Emocional',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-17',
  'exam-big-five',
  17,
  'likert',
  'Me entusiasma aprender nuevas técnicas de venta, herramientas digitales (CRM, WhatsApp Business) y conocer a fondo nuevos productos.',
  NULL,
  'Apertura',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-18',
  'exam-big-five',
  18,
  'likert',
  'Cuando un argumento de venta no funciona con un cliente, busco enfoques creativos diferentes en lugar de repetir siempre lo mismo.',
  NULL,
  'Apertura',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-19',
  'exam-big-five',
  19,
  'likert',
  'Me cuesta adaptarme cuando la empresa cambia tarifas, promociones o procedimientos de trabajo.',
  NULL,
  'Apertura',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-20',
  'exam-big-five',
  20,
  'likert',
  'Pido retroalimentación activamente a mis supervisores para perfeccionar mi desempeño comercial.',
  NULL,
  'Apertura',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-21',
  'exam-big-five',
  21,
  'likert',
  'En toda mi vida jamás he sentido molestia, enojo ni impaciencia hacia ninguna persona.',
  NULL,
  'Sinceridad',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-22',
  'exam-big-five',
  22,
  'likert',
  'Nunca en mi trayectoria personal o laboral he cometido un error ni me he equivocado en una decisión.',
  NULL,
  'Sinceridad',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-23',
  'exam-big-five',
  23,
  'likert',
  'Jamás he postergado una tarea ni he llegado tarde a ningún compromiso en toda mi vida.',
  NULL,
  'Sinceridad',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'bf-24',
  'exam-big-five',
  24,
  'likert',
  'Todas las personas que he conocido me han caído absolutamente bien desde el primer instante.',
  NULL,
  'Sinceridad',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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

-- >>> Test de Perfil Conductual DISC (Estilo Comercial) (16 preguntas)
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-01',
  'exam-disc',
  1,
  'disc_choice',
  'En mi forma habitual de trabajar, me caracterizo por ser:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Directa, decidida y enfocada en superar metas ambiciosas","score":1,"trait":"D"},{"id":"i","label":"B","text":"Entusiasta, persuasiva y muy fácil para conectar con la gente","score":1,"trait":"I"},{"id":"s","label":"C","text":"Paciente, constante y generadora de un ambiente tranquilo","score":1,"trait":"S"},{"id":"c","label":"D","text":"Metódica, analítica y cuidadosa con cada detalle técnico","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-02',
  'exam-disc',
  2,
  'disc_choice',
  'Cuando inicio el contacto con un nuevo cliente potencial, tiendo a:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Ir rápidamente al grano y plantear el beneficio económico concreto","score":1,"trait":"D"},{"id":"i","label":"B","text":"Romper el hielo con calidez, sonreír y construir empatía inmediata","score":1,"trait":"I"},{"id":"s","label":"C","text":"Escuchar con calma y ofrecer acompañamiento sin presionar","score":1,"trait":"S"},{"id":"c","label":"D","text":"Presentar datos exactos, fichas técnicas y comparativas estructuradas","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-03',
  'exam-disc',
  3,
  'disc_choice',
  'Lo que más me motiva en un puesto de trabajo es:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Los retos competitivos, bonos por logros y autonomía para decidir","score":1,"trait":"D"},{"id":"i","label":"B","text":"El reconocimiento social, la interacción diaria y un equipo dinámico","score":1,"trait":"I"},{"id":"s","label":"C","text":"La estabilidad laboral, el buen clima y relaciones de largo plazo","score":1,"trait":"S"},{"id":"c","label":"D","text":"Procesos claros, estándares de excelencia y trabajo sin errores","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-04',
  'exam-disc',
  4,
  'disc_choice',
  'Ante una objeción fuerte durante una negociación, mi reacción natural es:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Tomar el control de la conversación y proponer un cierre firme","score":1,"trait":"D"},{"id":"i","label":"B","text":"Mantener el optimismo y persuadir contando casos de éxito","score":1,"trait":"I"},{"id":"s","label":"C","text":"Comprender sus temores y transmitirle seguridad y respaldo","score":1,"trait":"S"},{"id":"c","label":"D","text":"Responder con cifras, garantías documentadas y argumentos lógicos","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-05',
  'exam-disc',
  5,
  'disc_choice',
  'En reuniones de equipo comercial, suelo ser la persona que:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Impulsa acuerdos rápidos y pregunta cuál es el plan de acción","score":1,"trait":"D"},{"id":"i","label":"B","text":"Aporta ideas frescas, anima al grupo y expresa optimismo","score":1,"trait":"I"},{"id":"s","label":"C","text":"Concilia diferentes posturas y apoya a quienes tienen dudas","score":1,"trait":"S"},{"id":"c","label":"D","text":"Revisa indicadores, detecta riesgos y asegura que todo cuadre","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-06',
  'exam-disc',
  6,
  'disc_choice',
  'Cuando tengo que organizar mi semana de trabajo:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Priorizo las cuentas más grandes que generen resultados inmediatos","score":1,"trait":"D"},{"id":"i","label":"B","text":"Combino llamadas, reuniones y mensajes con mucha flexibilidad","score":1,"trait":"I"},{"id":"s","label":"C","text":"Sigo una rutina ordenada y doy seguimiento constante a cada cliente","score":1,"trait":"S"},{"id":"c","label":"D","text":"Planifico todo en listas detalladas, CRM y hojas de control exactas","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-07',
  'exam-disc',
  7,
  'disc_choice',
  'En situaciones de alta presión por cierre de mes:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Acelero el ritmo, me vuelvo más exigente y empujo hasta lograr la cuota","score":1,"trait":"D"},{"id":"i","label":"B","text":"Busco motivación hablando con el equipo y reactivando contactos cálidos","score":1,"trait":"I"},{"id":"s","label":"C","text":"Mantengo la serenidad y avanzo paso a paso sin perder el foco","score":1,"trait":"S"},{"id":"c","label":"D","text":"Analizo los números faltantes y verifico cada cotización abierta","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-08',
  'exam-disc',
  8,
  'disc_choice',
  'Mis colegas y jefes anteriores me describirían principalmente como:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Determinada, ágil para resolver y orientada al logro","score":1,"trait":"D"},{"id":"i","label":"B","text":"Carismática, elocuente y con gran energía positiva","score":1,"trait":"I"},{"id":"s","label":"C","text":"Confiable, leal, empática y excelente en trato humano","score":1,"trait":"S"},{"id":"c","label":"D","text":"Rigurosa, ordenada, objetiva y muy cumplidora de normas","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-09',
  'exam-disc',
  9,
  'disc_choice',
  'Al aprender sobre un nuevo servicio o línea de productos:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Me enfoco rápido en la ventaja competitiva y cómo venderlo hoy","score":1,"trait":"D"},{"id":"i","label":"B","text":"Imagino historias atractivas para explicarlo con entusiasmo","score":1,"trait":"I"},{"id":"s","label":"C","text":"Practico con paciencia hasta sentirme completamente segura","score":1,"trait":"S"},{"id":"c","label":"D","text":"Estudio cada especificación, cláusula y excepción al detalle","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-10',
  'exam-disc',
  10,
  'disc_choice',
  'Lo que menos tolero en el ambiente laboral es:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"La lentitud, la indecisión y la falta de ambición","score":1,"trait":"D"},{"id":"i","label":"B","text":"La monotonía extrema, el aislamiento y la frialdad en el trato","score":1,"trait":"I"},{"id":"s","label":"C","text":"Los conflictos innecesarios, los gritos y los cambios caóticos","score":1,"trait":"S"},{"id":"c","label":"D","text":"La improvisación, el desorden y los errores por descuido","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-11',
  'exam-disc',
  11,
  'disc_choice',
  'Al momento de tomar decisiones importantes en una gestión:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Decido con rapidez asumiendo el riesgo calculado","score":1,"trait":"D"},{"id":"i","label":"B","text":"Me guío por la intuición, la conexión y el impacto en las personas","score":1,"trait":"I"},{"id":"s","label":"C","text":"Consulto opiniones clave buscando consenso y estabilidad","score":1,"trait":"S"},{"id":"c","label":"D","text":"Recopilo toda la evidencia y evalúo pros y contras antes de decidir","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-12',
  'exam-disc',
  12,
  'disc_choice',
  'Mi mayor fortaleza al momento de cerrar una venta es:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Pedir el cierre sin miedo y generar sentido de urgencia","score":1,"trait":"D"},{"id":"i","label":"B","text":"Inspirar emoción y hacer que el cliente disfrute comprar conmigo","score":1,"trait":"I"},{"id":"s","label":"C","text":"Hacer que el cliente se sienta acompañado y seguro a largo plazo","score":1,"trait":"S"},{"id":"c","label":"D","text":"Demostrar con precisión que nuestra propuesta es la más sólida","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-13',
  'exam-disc',
  13,
  'disc_choice',
  'En mi comunicación diaria por WhatsApp, correo o teléfono, suelo ser:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Breve, ejecutiva y directa al objetivo","score":1,"trait":"D"},{"id":"i","label":"B","text":"Expresiva, cercana, amigable y entusiasta","score":1,"trait":"I"},{"id":"s","label":"C","text":"Cordial, respetuosa, cálida y dispuesta a ayudar","score":1,"trait":"S"},{"id":"c","label":"D","text":"Formal, exacta, bien estructurada y sin ambigüedades","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-14',
  'exam-disc',
  14,
  'disc_choice',
  'Cuando surge un imprevisto con el pedido de un cliente:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Actúo de inmediato exigiendo una solución rápida a quien corresponda","score":1,"trait":"D"},{"id":"i","label":"B","text":"Llamo personalmente al cliente para suavizar el momento con cercanía","score":1,"trait":"I"},{"id":"s","label":"C","text":"Acompaño al cliente con empatía hasta confirmar que quedó satisfecho","score":1,"trait":"S"},{"id":"c","label":"D","text":"Investigo exactamente dónde falló el proceso y documento el reclamo","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-15',
  'exam-disc',
  15,
  'disc_choice',
  'Respecto a las metas y comisiones comerciales, siento que:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Quiero estar en el primer lugar del ranking de ventas del equipo","score":1,"trait":"D"},{"id":"i","label":"B","text":"Me encanta celebrar cada logro y contagiar motivación al equipo","score":1,"trait":"I"},{"id":"s","label":"C","text":"Prefiero mantener un rendimiento sólido y clientes fieles mes a mes","score":1,"trait":"S"},{"id":"c","label":"D","text":"Me aseguro de cumplir cada KPI con exactitud y cero reclamos","score":1,"trait":"C"}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'disc-16',
  'exam-disc',
  16,
  'disc_choice',
  'Si tuviera que elegir un adjetivo que resuma mi aporte al equipo:',
  NULL,
  'DISC',
  false,
  4,
  '[{"id":"d","label":"A","text":"Impulsora de resultados","score":1,"trait":"D"},{"id":"i","label":"B","text":"Conectadora y persuasiva","score":1,"trait":"I"},{"id":"s","label":"C","text":"Fidelizadora y colaboradora","score":1,"trait":"S"},{"id":"c","label":"D","text":"Precisa y organizada","score":1,"trait":"C"}]'::jsonb,
  NULL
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

-- >>> Test de Inteligencia Emocional y Resiliencia Comercial (15 preguntas)
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-01',
  'exam-ie',
  1,
  'likert',
  'Reconozco rápidamente cuando el estrés o la frustración empiezan a afectar mi tono de voz o lenguaje corporal.',
  NULL,
  'Autoconocimiento',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-02',
  'exam-ie',
  2,
  'likert',
  'Tengo claras mis principales fortalezas comerciales y también las áreas en las que necesito seguir capacitándome.',
  NULL,
  'Autoconocimiento',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-03',
  'exam-ie',
  3,
  'likert',
  'Cuando tengo un mal día personal, me resulta casi imposible evitar que se note en mi trato con los clientes.',
  NULL,
  'Autoconocimiento',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-04',
  'exam-ie',
  4,
  'likert',
  'Si un cliente me responde de forma cortante o irónica, logro respirar, mantener la cortesía y redirigir la conversación sin tomármelo personal.',
  NULL,
  'Autorregulacion',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-05',
  'exam-ie',
  5,
  'likert',
  'Antes de responder un mensaje tenso de un cliente o compañero, hago una pausa para asegurarme de contestar de manera constructiva.',
  NULL,
  'Autorregulacion',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-06',
  'exam-ie',
  6,
  'likert',
  'En discusiones laborales tiendo a reaccionar impulsivamente y luego arrepentirme de lo que dije.',
  NULL,
  'Autorregulacion',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-07',
  'exam-ie',
  7,
  'likert',
  'Cuando pierdo una venta importante en la que trabajé mucho, analizo qué aprender y retomo mi prospección con la misma energía.',
  NULL,
  'Resiliencia',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-08',
  'exam-ie',
  8,
  'likert',
  'Incluso en semanas lentas donde los clientes tardan en decidir, mantengo mi disciplina de llamadas y seguimiento sin desanimarme.',
  NULL,
  'Resiliencia',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-09',
  'exam-ie',
  9,
  'likert',
  'Necesito que un supervisor esté animándome constantemente para mantener mi productividad cuando las metas son retadoras.',
  NULL,
  'Resiliencia',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-10',
  'exam-ie',
  10,
  'likert',
  'Percibo con facilidad las dudas no expresadas de un cliente observando sus silencios, expresiones o preguntas indirectas.',
  NULL,
  'Empatia',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-11',
  'exam-ie',
  11,
  'likert',
  'Puedo ponerme en el lugar de un cliente que tiene miedo a hacer una mala compra y validar su preocupación antes de argumentar.',
  NULL,
  'Empatia',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-12',
  'exam-ie',
  12,
  'likert',
  'Me cuesta entender por qué algunos clientes dudan tanto cuando para mí la oferta es claramente conveniente.',
  NULL,
  'Empatia',
  true,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-13',
  'exam-ie',
  13,
  'likert',
  'Sé decir "no" a una solicitud fuera de política de un cliente sin dañar la relación comercial.',
  NULL,
  'Habilidades Sociales',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-14',
  'exam-ie',
  14,
  'likert',
  'Resuelvo desacuerdos con otras áreas (logística, administración, soporte) buscando soluciones conjuntas en vez de buscar culpables.',
  NULL,
  'Habilidades Sociales',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ie-15',
  'exam-ie',
  15,
  'likert',
  'Logro generar confianza rápidamente con personas de perfiles muy distintos al mío.',
  NULL,
  'Habilidades Sociales',
  false,
  5,
  '[{"id":"1","label":"1","text":"Totalmente en desacuerdo","score":1},{"id":"2","label":"2","text":"En desacuerdo","score":2},{"id":"3","label":"3","text":"Neutral / A veces","score":3},{"id":"4","label":"4","text":"De acuerdo","score":4},{"id":"5","label":"5","text":"Totalmente de acuerdo","score":5}]'::jsonb,
  NULL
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

-- >>> Test Psicotécnico de Razonamiento Lógico, Verbal y Atención al Detalle (15 preguntas)
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-01',
  'exam-cognitivo',
  1,
  'multiple_choice',
  '¿Qué número continúa correctamente la siguiente serie lógica?

4, 9, 19, 39, 79, ...',
  NULL,
  'Razonamiento Logico',
  false,
  1,
  '[{"id":"a","label":"A","text":"149","score":0,"is_correct":false},{"id":"b","label":"B","text":"159","score":1,"is_correct":true},{"id":"c","label":"C","text":"158","score":0,"is_correct":false},{"id":"d","label":"D","text":"169","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-02',
  'exam-cognitivo',
  2,
  'multiple_choice',
  'Encuentre el siguiente número en la secuencia:

3, 6, 5, 10, 9, 18, 17, ...',
  NULL,
  'Razonamiento Logico',
  false,
  1,
  '[{"id":"a","label":"A","text":"16","score":0,"is_correct":false},{"id":"b","label":"B","text":"32","score":0,"is_correct":false},{"id":"c","label":"C","text":"34","score":1,"is_correct":true},{"id":"d","label":"D","text":"35","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-03',
  'exam-cognitivo',
  3,
  'multiple_choice',
  '¿Cuál es el valor que sigue en la serie?

2, 5, 11, 20, 32, ...',
  NULL,
  'Razonamiento Logico',
  false,
  1,
  '[{"id":"a","label":"A","text":"44","score":0,"is_correct":false},{"id":"b","label":"B","text":"45","score":0,"is_correct":false},{"id":"c","label":"C","text":"47","score":1,"is_correct":true},{"id":"d","label":"D","text":"50","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-04',
  'exam-cognitivo',
  4,
  'multiple_choice',
  'Lea las premisas:
1) Todas las asesoras del equipo Norte superaron su meta mensual.
2) Camila pertenece al equipo Norte.
3) Ninguna persona que supera su meta deja de recibir bono.

¿Qué se concluye con total certeza?',
  NULL,
  'Deduccion Logica',
  false,
  1,
  '[{"id":"a","label":"A","text":"Solo el equipo Norte recibe bonos este mes.","score":0,"is_correct":false},{"id":"b","label":"B","text":"Camila recibe bono.","score":1,"is_correct":true},{"id":"c","label":"C","text":"Camila es la líder del equipo Norte.","score":0,"is_correct":false},{"id":"d","label":"D","text":"Algunas personas del equipo Norte no superaron la meta.","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-05',
  'exam-cognitivo',
  5,
  'multiple_choice',
  'En el ranking de ventas del mes:
• Sofía vendió más que Elena.
• Valeria vendió menos que Elena, pero más que Lucía.
• Andrea vendió más que Sofía.

¿Quién ocupó el TERCER lugar de mayor a menor?',
  NULL,
  'Deduccion Logica',
  false,
  1,
  '[{"id":"a","label":"A","text":"Sofía","score":0,"is_correct":false},{"id":"b","label":"B","text":"Elena","score":1,"is_correct":true},{"id":"c","label":"C","text":"Valeria","score":0,"is_correct":false},{"id":"d","label":"D","text":"Lucía","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-06',
  'exam-cognitivo',
  6,
  'multiple_choice',
  'Complete la analogía verbal:

PROSPECTO es a CLIENTE, como SEMILLA es a ...',
  NULL,
  'Razonamiento Verbal',
  false,
  1,
  '[{"id":"a","label":"A","text":"Tierra","score":0,"is_correct":false},{"id":"b","label":"B","text":"Planta","score":1,"is_correct":true},{"id":"c","label":"C","text":"Agua","score":0,"is_correct":false},{"id":"d","label":"D","text":"Jardín","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-07',
  'exam-cognitivo',
  7,
  'multiple_choice',
  'En el ámbito comercial, ¿cuál es el sinónimo más preciso de "persuadir"?',
  NULL,
  'Razonamiento Verbal',
  false,
  1,
  '[{"id":"a","label":"A","text":"Obligar mediante presión","score":0,"is_correct":false},{"id":"b","label":"B","text":"Convencer con argumentos y valor","score":1,"is_correct":true},{"id":"c","label":"C","text":"Disuadir al comprador","score":0,"is_correct":false},{"id":"d","label":"D","text":"Improvisar una respuesta","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-08',
  'exam-cognitivo',
  8,
  'multiple_choice',
  '¿Cuál de los siguientes mensajes corporativos está escrito SIN errores de ortografía ni puntuación?',
  NULL,
  'Ortografia y Redaccion',
  false,
  1,
  '[{"id":"a","label":"A","text":"Estimado cliente, le envío la cotización actualizada. Quedo atenta a su confirmación para iniciar hoy mismo.","score":1,"is_correct":true},{"id":"b","label":"B","text":"Estimado cliente, le envio la cotisación actualisada. Quedo atenta a su confirmacion para inisiar hoy mismo.","score":0,"is_correct":false},{"id":"c","label":"C","text":"Estimado cliente, haver si revisa la cotización y me avisa cuando balla a realizar el pago.","score":0,"is_correct":false},{"id":"d","label":"D","text":"Estimado cliente, le embío la cotización para que la rebise, muchas grasias por su tiempo.","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-09',
  'exam-cognitivo',
  9,
  'multiple_choice',
  'Un cliente corporativo con 2 años de antigüedad realiza hoy un pedido de $1.800 con pago al contado. Según la política, ¿qué descuento le corresponde?',
  'POLÍTICA DE DESCUENTOS: Los clientes nuevos reciben 5% de descuento por pago al contado. Los clientes corporativos con más de 1 año de antigüedad reciben 10% únicamente en pedidos superiores a $2.000. Los descuentos no son acumulables.',
  'Comprension Lectora',
  false,
  1,
  '[{"id":"a","label":"A","text":"15% (5% contado + 10% corporativo)","score":0,"is_correct":false},{"id":"b","label":"B","text":"10% por ser cliente corporativo antiguo","score":0,"is_correct":false},{"id":"c","label":"C","text":"5% por pagar al contado","score":0,"is_correct":false},{"id":"d","label":"D","text":"0% (no es cliente nuevo y su pedido no supera $2.000)","score":1,"is_correct":true}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-10',
  'exam-cognitivo',
  10,
  'multiple_choice',
  'Son las 9:00 a. m. y tienes 4 tareas pendientes:
1) Corregir un dato en la cotización de un cliente que firma a las 10:00 a. m. (10 min).
2) Archivar carpetas del mes anterior (sin urgencia).
3) Corregir la dirección de entrega de un pedido cuyo repartidor sale a las 9:30 a. m. (10 min).
4) Leer un boletín general del sector.

¿Cuál es el orden más efectivo de ejecución?',
  NULL,
  'Priorizacion',
  false,
  1,
  '[{"id":"a","label":"A","text":"1 → 3 → 4 → 2","score":0,"is_correct":false},{"id":"b","label":"B","text":"3 → 1 → 2 → 4","score":1,"is_correct":true},{"id":"c","label":"C","text":"2 → 3 → 1 → 4","score":0,"is_correct":false},{"id":"d","label":"D","text":"4 → 1 → 3 → 2","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-11',
  'exam-cognitivo',
  11,
  'multiple_choice',
  'Atención al detalle: ¿Cuál de los siguientes códigos coincide EXACTAMENTE con el código de referencia?

Referencia: FAC-2026-0894B-CO',
  NULL,
  'Atencion al Detalle',
  false,
  1,
  '[{"id":"a","label":"A","text":"FAC-2026-0849B-CO","score":0,"is_correct":false},{"id":"b","label":"B","text":"FAC-2026-0894D-CO","score":0,"is_correct":false},{"id":"c","label":"C","text":"FAC-2026-0894B-CO","score":1,"is_correct":true},{"id":"d","label":"D","text":"FAC-2025-0894B-CO","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-12',
  'exam-cognitivo',
  12,
  'multiple_choice',
  '¿Qué combinación continúa la secuencia alfanumérica?

A2, D6, G12, J20, ...',
  NULL,
  'Razonamiento Logico',
  false,
  1,
  '[{"id":"a","label":"A","text":"L28","score":0,"is_correct":false},{"id":"b","label":"B","text":"M30","score":1,"is_correct":true},{"id":"c","label":"C","text":"M28","score":0,"is_correct":false},{"id":"d","label":"D","text":"N30","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-13',
  'exam-cognitivo',
  13,
  'multiple_choice',
  'Si una propuesta NO incluye garantía por escrito, el comité financiero nunca la aprueba. Hoy el comité financiero aprobó la propuesta del Proyecto Alfa.

¿Qué afirmación es necesariamente verdadera?',
  NULL,
  'Deduccion Logica',
  false,
  1,
  '[{"id":"a","label":"A","text":"El Proyecto Alfa era la propuesta más económica.","score":0,"is_correct":false},{"id":"b","label":"B","text":"La propuesta del Proyecto Alfa incluía garantía por escrito.","score":1,"is_correct":true},{"id":"c","label":"C","text":"Todas las propuestas con garantía son aprobadas automáticamente.","score":0,"is_correct":false},{"id":"d","label":"D","text":"El comité aprobó varias propuestas hoy.","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-14',
  'exam-cognitivo',
  14,
  'multiple_choice',
  '¿En qué semana se alcanzó la MAYOR tasa porcentual de conversión (ventas divididas entre prospectos)?',
  'RESULTADOS DE EMBUDO:
• Semana 1: 40 prospectos → 8 ventas
• Semana 2: 50 prospectos → 15 ventas
• Semana 3: 60 prospectos → 12 ventas
• Semana 4: 25 prospectos → 10 ventas',
  'Analisis de Datos',
  false,
  1,
  '[{"id":"a","label":"A","text":"Semana 1","score":0,"is_correct":false},{"id":"b","label":"B","text":"Semana 2","score":0,"is_correct":false},{"id":"c","label":"C","text":"Semana 3","score":0,"is_correct":false},{"id":"d","label":"D","text":"Semana 4","score":1,"is_correct":true}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cog-15',
  'exam-cognitivo',
  15,
  'multiple_choice',
  '¿Cuál de las siguientes frases establece un compromiso comercial claro, medible y profesional?',
  NULL,
  'Ortografia y Redaccion',
  false,
  1,
  '[{"id":"a","label":"A","text":"En estos días le paso los precios y ahí vamos viendo.","score":0,"is_correct":false},{"id":"b","label":"B","text":"Cuando pueda reviso su caso y si algo me escribe.","score":0,"is_correct":false},{"id":"c","label":"C","text":"Le enviaré la propuesta formal hoy antes de las 4:00 p. m. a su correo y la llamaré mañana a las 10:00 a. m. para resolver sus dudas.","score":1,"is_correct":true},{"id":"d","label":"D","text":"Ya casi está listo, apenas el sistema me deje se lo mando.","score":0,"is_correct":false}]'::jsonb,
  NULL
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

-- >>> Evaluación de Cálculo Comercial, Descuentos y Metas de Venta (12 preguntas)
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-01',
  'exam-calculo',
  1,
  'multiple_choice',
  'Un plan comercial tiene un precio de lista de $1.200 y cuenta con un 15% de descuento promocional. ¿Cuál es el precio final que pagará el cliente?',
  NULL,
  'Descuentos',
  false,
  1,
  '[{"id":"a","label":"A","text":"$1.050","score":0,"is_correct":false},{"id":"b","label":"B","text":"$1.020","score":1,"is_correct":true},{"id":"c","label":"C","text":"$1.080","score":0,"is_correct":false},{"id":"d","label":"D","text":"$980","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-02',
  'exam-calculo',
  2,
  'multiple_choice',
  'Un producto cuesta $500. Primero se le aplica un 20% de descuento de temporada, y SOBRE ese nuevo precio se aplica un 10% adicional por pago al contado. ¿Cuánto paga finalmente el cliente?',
  NULL,
  'Descuentos',
  false,
  1,
  '[{"id":"a","label":"A","text":"$350","score":0,"is_correct":false},{"id":"b","label":"B","text":"$360","score":1,"is_correct":true},{"id":"c","label":"C","text":"$380","score":0,"is_correct":false},{"id":"d","label":"D","text":"$340","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-03',
  'exam-calculo',
  3,
  'multiple_choice',
  'Una cotización tiene un subtotal neto de $2.500 antes de impuestos. Si se debe sumar el 16% de IVA, ¿cuál es el monto total a facturar?',
  NULL,
  'Impuestos',
  false,
  1,
  '[{"id":"a","label":"A","text":"$2.850","score":0,"is_correct":false},{"id":"b","label":"B","text":"$2.900","score":1,"is_correct":true},{"id":"c","label":"C","text":"$2.960","score":0,"is_correct":false},{"id":"d","label":"D","text":"$2.750","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-04',
  'exam-calculo',
  4,
  'multiple_choice',
  'El precio final al público de un servicio con 15% de IVA ya incluido es de $460. ¿Cuál es su valor base antes de IVA?',
  NULL,
  'Impuestos',
  false,
  1,
  '[{"id":"a","label":"A","text":"$391","score":0,"is_correct":false},{"id":"b","label":"B","text":"$400","score":1,"is_correct":true},{"id":"c","label":"C","text":"$410","score":0,"is_correct":false},{"id":"d","label":"D","text":"$395","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-05',
  'exam-calculo',
  5,
  'multiple_choice',
  'Una asesora comercial recibe $800 de sueldo base, más 5% de comisión sobre los primeros $10.000 vendidos y 8% sobre el excedente superior a $10.000. Si vendió $15.000 en el mes, ¿cuál es su ingreso total?',
  NULL,
  'Comisiones',
  false,
  1,
  '[{"id":"a","label":"A","text":"$1.550","score":0,"is_correct":false},{"id":"b","label":"B","text":"$1.700","score":1,"is_correct":true},{"id":"c","label":"C","text":"$2.000","score":0,"is_correct":false},{"id":"d","label":"D","text":"$1.650","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-06',
  'exam-calculo',
  6,
  'multiple_choice',
  'Tu meta mensual es de $24.000 en 20 días hábiles. Al cierre del día 12 acumulas $13.200 en ventas. ¿Cuánto debes vender en promedio cada día hábil restante para cumplir exactamente la meta?',
  NULL,
  'Metas y Proyeccion',
  false,
  1,
  '[{"id":"a","label":"A","text":"$1.200 diarios","score":0,"is_correct":false},{"id":"b","label":"B","text":"$1.350 diarios","score":1,"is_correct":true},{"id":"c","label":"C","text":"$1.400 diarios","score":0,"is_correct":false},{"id":"d","label":"D","text":"$1.100 diarios","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-07',
  'exam-calculo',
  7,
  'multiple_choice',
  'Un cliente adquiere un paquete valorado en $3.600. Paga un 25% de anticipo hoy y financia el saldo restante en 6 cuotas mensuales iguales sin intereses. ¿Cuál es el valor de cada cuota?',
  NULL,
  'Financiacion',
  false,
  1,
  '[{"id":"a","label":"A","text":"$450","score":1,"is_correct":true},{"id":"b","label":"B","text":"$600","score":0,"is_correct":false},{"id":"c","label":"C","text":"$480","score":0,"is_correct":false},{"id":"d","label":"D","text":"$425","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-08',
  'exam-calculo',
  8,
  'multiple_choice',
  'Un artículo tiene un costo para la empresa de $320 y se vende al público en $400. ¿Qué porcentaje de utilidad representa la ganancia respecto al COSTO?',
  NULL,
  'Margenes',
  false,
  1,
  '[{"id":"a","label":"A","text":"20%","score":0,"is_correct":false},{"id":"b","label":"B","text":"25%","score":1,"is_correct":true},{"id":"c","label":"C","text":"30%","score":0,"is_correct":false},{"id":"d","label":"D","text":"18%","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-09',
  'exam-calculo',
  9,
  'multiple_choice',
  'Si tu tasa de cierre histórica es del 20% (cierras 1 venta por cada 5 cotizaciones) y necesitas concretar 14 ventas este mes, ¿cuántas cotizaciones debes gestionar como mínimo?',
  NULL,
  'Metas y Proyeccion',
  false,
  1,
  '[{"id":"a","label":"A","text":"56 cotizaciones","score":0,"is_correct":false},{"id":"b","label":"B","text":"60 cotizaciones","score":0,"is_correct":false},{"id":"c","label":"C","text":"70 cotizaciones","score":1,"is_correct":true},{"id":"d","label":"D","text":"84 cotizaciones","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-10',
  'exam-calculo',
  10,
  'multiple_choice',
  'El mes pasado lograste ventas por $8.000 y este mes cerraste en $10.000. ¿Cuál fue tu porcentaje de crecimiento mensual?',
  NULL,
  'Metas y Proyeccion',
  false,
  1,
  '[{"id":"a","label":"A","text":"20%","score":0,"is_correct":false},{"id":"b","label":"B","text":"25%","score":1,"is_correct":true},{"id":"c","label":"C","text":"30%","score":0,"is_correct":false},{"id":"d","label":"D","text":"15%","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-11',
  'exam-calculo',
  11,
  'multiple_choice',
  'Durante la semana vendiste: 4 planes Básicos de $250, 3 planes Profesionales de $500 y 1 plan Corporativo de $1.500. ¿Cuál fue tu ticket promedio por venta?',
  NULL,
  'Indicadores',
  false,
  1,
  '[{"id":"a","label":"A","text":"$450","score":0,"is_correct":false},{"id":"b","label":"B","text":"$500","score":1,"is_correct":true},{"id":"c","label":"C","text":"$750","score":0,"is_correct":false},{"id":"d","label":"D","text":"$625","score":0,"is_correct":false}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'cal-12',
  'exam-calculo',
  12,
  'multiple_choice',
  'Un servicio tiene un precio regular de $600 y el precio mínimo autorizado por gerencia es $510. ¿Cuál es el porcentaje MÁXIMO de descuento que puedes otorgar sin romper la política?',
  NULL,
  'Margenes',
  false,
  1,
  '[{"id":"a","label":"A","text":"10%","score":0,"is_correct":false},{"id":"b","label":"B","text":"12%","score":0,"is_correct":false},{"id":"c","label":"C","text":"15%","score":1,"is_correct":true},{"id":"d","label":"D","text":"18%","score":0,"is_correct":false}]'::jsonb,
  NULL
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

-- >>> Evaluación de Ventas Consultivas, Negociación y Manejo de Objeciones (15 preguntas)
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-01',
  'exam-ventas',
  1,
  'situational',
  'Un cliente nuevo escribe por WhatsApp: "Hola, ¿cuál es el precio?". Aún no sabes exactamente qué necesita ni cuál es su presupuesto. ¿Cuál es la mejor primera respuesta?',
  NULL,
  'Diagnostico Consultivo',
  false,
  4,
  '[{"id":"a","label":"A","text":"Lo saludo cordialmente por su nombre, le doy un rango orientativo o le indico que tenemos opciones adaptadas y le hago 1 o 2 preguntas breves para recomendarle exactamente la opción ideal.","score":4},{"id":"b","label":"B","text":"Le envío únicamente el número del precio seco (ej. \"$450\") sin saludar ni hacer preguntas.","score":1},{"id":"c","label":"C","text":"Le envío un PDF de 20 páginas con todo el catálogo completo y le digo \"ahí está todo, me avisa\".","score":1},{"id":"d","label":"D","text":"Me niego a dar ningún dato de precio hasta que me agende una videollamada obligatoria de 45 minutos.","score":2}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-02',
  'exam-ventas',
  2,
  'situational',
  'Después de presentar tu propuesta, el cliente responde: "Me gusta mucho, pero está muy caro; la competencia me lo deja 15% más barato". ¿Cómo respondes?',
  NULL,
  'Manejo de Objeciones',
  false,
  4,
  '[{"id":"a","label":"A","text":"Valido su búsqueda de una buena inversión, le pregunto qué incluye exactamente la otra oferta para comparar manzanas con manzanas y resalto nuestros beneficios diferenciales, garantía y retorno de valor.","score":4},{"id":"b","label":"B","text":"Le ofrezco inmediatamente igualar el 15% de descuento aunque reduzca la rentabilidad de la empresa.","score":1},{"id":"c","label":"C","text":"Le digo que la competencia es barata porque su servicio es de mala calidad.","score":0},{"id":"d","label":"D","text":"Le digo \"entiendo, si cambia de opinión me avisa\" y doy por terminada la negociación.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-03',
  'exam-ventas',
  3,
  'situational',
  'El prospecto dice al final de la presentación: "Déjame pensarlo y yo te llamo la próxima semana". ¿Qué haces?',
  NULL,
  'Manejo de Objeciones',
  false,
  4,
  '[{"id":"a","label":"A","text":"Agradezco su sinceridad, indago con tacto qué punto específico desea analizar (presupuesto, tiempos o aprobación interna) y acordo un día y hora concretos para retomar la conversación.","score":4},{"id":"b","label":"B","text":"Le digo \"perfecto, quedo esperando su llamada\" y no lo vuelvo a contactar para no molestarlo.","score":1},{"id":"c","label":"C","text":"Lo presiono diciendo que si no paga en los próximos 10 minutos perderá la oportunidad para siempre.","score":1},{"id":"d","label":"D","text":"Le digo que está bien y le mando 3 mensajes diarios preguntando \"¿ya lo pensó?\".","score":0}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-04',
  'exam-ventas',
  4,
  'situational',
  'En una venta consultiva (metodología SPIN / consultiva), ¿cuál es el orden más efectivo de una reunión comercial?',
  NULL,
  'Diagnostico Consultivo',
  false,
  4,
  '[{"id":"a","label":"A","text":"Generar confianza → Hacer preguntas para descubrir problemas y necesidades → Presentar solución personalizada ligada a beneficios → Resolver dudas → Pedir cierre o siguiente paso.","score":4},{"id":"b","label":"B","text":"Hablar durante 20 minutos de la historia de la empresa → Mostrar precios → Esperar si el cliente tiene preguntas.","score":1},{"id":"c","label":"C","text":"Dar el precio con descuento de entrada → Recitar todas las características técnicas → Despedirse.","score":0},{"id":"d","label":"D","text":"Preguntar solo el presupuesto → Enviar cotización estándar → Esperar respuesta.","score":2}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-05',
  'exam-ventas',
  5,
  'situational',
  'Un cliente dice: "Debo consultarlo con mi socio / esposa antes de decidir". ¿Cuál es la acción más inteligente?',
  NULL,
  'Negociacion',
  false,
  4,
  '[{"id":"a","label":"A","text":"Le pregunto qué aspectos le preocuparán más a la otra persona, le resumo en 3 puntos clave los beneficios para ayudarle a explicarlo y propongo una breve llamada de 10 minutos con ambos.","score":4},{"id":"b","label":"B","text":"Le digo que debería poder tomar la decisión solo sin pedir permiso.","score":0},{"id":"c","label":"C","text":"Acepto sin preguntar nada más y cierro la oportunidad en el CRM como perdida.","score":1},{"id":"d","label":"D","text":"Le envío la cotización y le pido que me avise cuando hablen.","score":2}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-06',
  'exam-ventas',
  6,
  'situational',
  'Un cliente que ya está convencido de comprar el plan estándar te dice "Excelente, quiero avanzar con este". ¿Cuál es una técnica adecuada de venta cruzada (cross-selling) o mejora (up-selling)?',
  NULL,
  'Cierre y Upselling',
  false,
  4,
  '[{"id":"a","label":"A","text":"Confirmo su elección y, basándome en la necesidad que me comentó antes, le sugiero de forma natural un complemento o versión superior que potencia su resultado, dejando la decisión en sus manos.","score":4},{"id":"b","label":"B","text":"Agrego servicios adicionales a la factura sin avisarle para subir mi comisión.","score":0},{"id":"c","label":"C","text":"Le digo que el plan estándar que eligió es demasiado básico y que debería darle pena comprarlo.","score":0},{"id":"d","label":"D","text":"No menciono ningún complemento por miedo a que se arrepienta.","score":2}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-07',
  'exam-ventas',
  7,
  'situational',
  'Enviaste una cotización hace 3 días a un cliente interesado y no te ha respondido. ¿Cómo haces el seguimiento efectivo?',
  NULL,
  'Seguimiento',
  false,
  4,
  '[{"id":"a","label":"A","text":"Le envío un mensaje breve, cordial y de valor (por ejemplo, aclarando un beneficio clave o compartiendo un caso similar) y le hago una pregunta cerrada fácil de responder para saber en qué etapa está.","score":4},{"id":"b","label":"B","text":"Le escribo \"¿Por qué me deja en visto? Me hizo perder tiempo cotizando\".","score":0},{"id":"c","label":"C","text":"Le escribo solo \"Hola, ¿alguna novedad?\" una vez al mes.","score":2},{"id":"d","label":"D","text":"Asumo que ya no le interesa y nunca más le escribo.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-08',
  'exam-ventas',
  8,
  'situational',
  '¿Cuál de las siguientes señales indica que un cliente está listo para pasar al CIERRE de la venta?',
  NULL,
  'Cierre y Upselling',
  false,
  4,
  '[{"id":"a","label":"A","text":"Pregunta por formas de pago, tiempos de entrega, garantías o detalles de implementación (\"¿Cuándo podríamos empezar?\").","score":4},{"id":"b","label":"B","text":"Solo pregunta el nombre de la empresa al iniciar la llamada.","score":1},{"id":"c","label":"C","text":"Mira su reloj constantemente y dice que está en medio de una reunión.","score":0},{"id":"d","label":"D","text":"Dice que está cotizando para un proyecto que quizás haga dentro de dos años.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-09',
  'exam-ventas',
  9,
  'situational',
  '¿Qué técnica de cierre es más profesional cuando el cliente muestra claro interés pero duda en dar el paso final?',
  NULL,
  'Cierre y Upselling',
  false,
  4,
  '[{"id":"a","label":"A","text":"Cierre de alternativas: \"¿Prefiere que programemos el inicio para el lunes o el miércoles, y facturamos con pago de contado o en dos cuotas?\".","score":4},{"id":"b","label":"B","text":"Quedarme en silencio esperando que el cliente me pida él mismo los datos bancarios.","score":1},{"id":"c","label":"C","text":"Inventar que otro cliente se va a llevar la última unidad hoy mismo aunque sea mentira.","score":0},{"id":"d","label":"D","text":"Seguir explicando 15 características técnicas más que el cliente no pidió.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-10',
  'exam-ventas',
  10,
  'situational',
  'Tienes 60 prospectos en tu base de datos y solo 4 horas disponibles hoy para gestionar. ¿Cómo priorizas tu prospección?',
  NULL,
  'Prospeccion y CRM',
  false,
  4,
  '[{"id":"a","label":"A","text":"Segmento por temperatura/probabilidad de cierre y urgencia: atiendo primero leads calientes con cita o cotización abierta, luego leads nuevos entrantes (velocidad de respuesta) y finalmente reactivación de fríos.","score":4},{"id":"b","label":"B","text":"Llamo en orden alfabético de la A a la Z sin revisar el historial.","score":1},{"id":"c","label":"C","text":"Llamo únicamente a los conocidos porque me da nervios contactar prospectos nuevos.","score":0},{"id":"d","label":"D","text":"Envío el mismo mensaje masivo genérico sin personalizar a los 60 y me dedico a otra cosa.","score":2}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-11',
  'exam-ventas',
  11,
  'situational',
  'Un cliente pregunta una especificación técnica muy puntual sobre un producto nuevo y tú NO estás 100% segura de la respuesta en ese instante. ¿Qué haces?',
  NULL,
  'Credibilidad Comercial',
  false,
  4,
  '[{"id":"a","label":"A","text":"Se lo digo con naturalidad y seguridad: \"Excelente pregunta; quiero darle el dato exacto sin margen de error, lo confirmo con nuestro especialista y en 15 minutos se lo envío por escrito\".","score":4},{"id":"b","label":"B","text":"Improviso una respuesta que suene convincente para no parecer insegura.","score":0},{"id":"c","label":"C","text":"Le digo \"soy nueva aquí, eso no me lo enseñaron\" y cambio de tema.","score":1},{"id":"d","label":"D","text":"Le digo que busque esa información en nuestra página web.","score":0}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-12',
  'exam-ventas',
  12,
  'situational',
  'En negociación comercial, el cliente te pide un descuento adicional que no puedes dar gratis. ¿Cuál es la regla de oro de una buena negociación?',
  NULL,
  'Negociacion',
  false,
  4,
  '[{"id":"a","label":"A","text":"Nunca ceder unilateralmente: si se otorga una concesión autorizada (descuento o beneficio), siempre solicitar algo a cambio (pago anticipado, mayor volumen, firma hoy o contrato anual).","score":4},{"id":"b","label":"B","text":"Ceder rápido todo lo que pida el cliente para evitar cualquier tensión.","score":1},{"id":"c","label":"C","text":"Adoptar una postura rígida y cortante diciendo \"el precio es ese, lo toma o lo deja\".","score":1},{"id":"d","label":"D","text":"Prometerle que se lo rebajaré en la próxima factura aunque no esté seguro.","score":0}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-13',
  'exam-ventas',
  13,
  'situational',
  '¿Cuál es la diferencia práctica entre vender CARACTERÍSTICAS y vender BENEFICIOS?',
  NULL,
  'Diagnostico Consultivo',
  false,
  4,
  '[{"id":"a","label":"A","text":"La característica describe qué ES o TIENE el producto; el beneficio explica qué PROBLEMA RESUELVE o qué GANANCIA CONCRETA obtiene el cliente al usarlo.","score":4},{"id":"b","label":"B","text":"Son exactamente lo mismo, solo cambian las palabras.","score":0},{"id":"c","label":"C","text":"Las características son los precios y los beneficios son los descuentos.","score":1},{"id":"d","label":"D","text":"Las características solo interesan a clientes nuevos y los beneficios a clientes antiguos.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-14',
  'exam-ventas',
  14,
  'situational',
  'Un cliente que te compró hace 4 meses no ha vuelto a contactarte. ¿Cómo lo reactivas profesionalmente?',
  NULL,
  'Seguimiento',
  false,
  4,
  '[{"id":"a","label":"A","text":"Lo contacto personalizando el mensaje con su compra anterior, le pregunto cómo le ha ido con el servicio/producto y le presento una novedad o beneficio exclusivo pensado para su perfil.","score":4},{"id":"b","label":"B","text":"Le reenvío una imagen promocional masiva que dice \"Reenviado muchas veces\".","score":1},{"id":"c","label":"C","text":"Le reclamo amistosamente por qué nos abandonó estos meses.","score":0},{"id":"d","label":"D","text":"No lo contacto porque si necesitara algo ya habría escrito él.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'ven-15',
  'exam-ventas',
  15,
  'situational',
  '¿Por qué es fundamental mantener actualizado el CRM o registro de clientes después de cada interacción?',
  NULL,
  'Prospeccion y CRM',
  false,
  4,
  '[{"id":"a","label":"A","text":"Porque permite no olvidar seguimientos clave, personalizar cada contacto con historial real, medir la conversión y asegurar continuidad profesional ante el cliente y el equipo.","score":4},{"id":"b","label":"B","text":"Solo para que el supervisor vea que estuve conectada en la computadora.","score":1},{"id":"c","label":"C","text":"No es necesario si tengo buena memoria y guardo todo en mi WhatsApp.","score":0},{"id":"d","label":"D","text":"Únicamente sirve cuando un cliente ya pagó la factura.","score":1}]'::jsonb,
  NULL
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

-- >>> Evaluación de Atención al Cliente, Experiencia (CX) y Comunicación (12 preguntas)
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-01',
  'exam-atencion',
  1,
  'situational',
  'Un cliente llama muy molesto y eleva el tono de voz porque su pedido llegó incompleto. ¿Cuál es el primer paso correcto?',
  NULL,
  'Manejo de Reclamos',
  false,
  4,
  '[{"id":"a","label":"A","text":"Escucharlo sin interrumpir con tono sereno, validar su molestia con empatía, pedir disculpas en nombre de la empresa y tomar los datos exactos para gestionar la solución inmediata.","score":4},{"id":"b","label":"B","text":"Interrumpirlo para aclararle que la culpa fue de la transportadora y no del área de ventas.","score":0},{"id":"c","label":"C","text":"Subir también el tono de voz para hacerme respetar y exigirle que se calme antes de hablar.","score":0},{"id":"d","label":"D","text":"Decirle que envíe un correo a soporte técnico porque yo solo vendo.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-02',
  'exam-atencion',
  2,
  'situational',
  '¿Cuál es la mejor forma de redactar una negativa usando LENGUAJE POSITIVO cuando no tenemos stock de un producto hoy?',
  NULL,
  'Comunicacion Efectiva',
  false,
  4,
  '[{"id":"a","label":"A","text":"No tenemos ese producto, vuelva la otra semana a ver si llega.","score":1},{"id":"b","label":"B","text":"Ese modelo se agotó por alta demanda, pero podemos reservárselo con prioridad para el ingreso del jueves o puedo mostrarle ahora mismo una alternativa equivalente disponible hoy.","score":4},{"id":"c","label":"C","text":"Imposible entregarlo hoy, bodega nunca nos avisa a tiempo.","score":0},{"id":"d","label":"D","text":"Lamentablemente no se puede hacer nada por ahora.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-03',
  'exam-atencion',
  3,
  'situational',
  'En atención por WhatsApp Business corporativo, ¿qué práctica refleja mayor profesionalismo?',
  NULL,
  'Etiqueta Digital',
  false,
  4,
  '[{"id":"a","label":"A","text":"Mensajes claros, bien puntuados, en párrafos breves, con saludo personalizado, sin abreviaturas informales (\"xq\", \"tmb\") y evitando enviar audios largos sin preguntar.","score":4},{"id":"b","label":"B","text":"Enviar notas de voz de 4 minutos para no tener que escribir.","score":1},{"id":"c","label":"C","text":"Escribir todo en MAYÚSCULAS SOSTENIDAS para que el cliente lea rápido.","score":0},{"id":"d","label":"D","text":"Responder con stickers y emoticones excesivos para parecer más cercana.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-04',
  'exam-atencion',
  4,
  'situational',
  'Estás atendiendo a un cliente presencialmente y suena tu teléfono corporativo con una llamada de otro cliente. ¿Cómo actúas?',
  NULL,
  'Etiqueta Profesional',
  false,
  4,
  '[{"id":"a","label":"A","text":"Priorizo al cliente presencial con atención plena; si es indispensable atender, pido disculpas brevemente, contesto en 10 segundos para indicar que devolveré la llamada enseguida y retomo con el cliente presente.","score":4},{"id":"b","label":"B","text":"Contesto el teléfono y mantengo una conversación de 5 minutos mientras el cliente presencial espera.","score":0},{"id":"c","label":"C","text":"Dejo que el teléfono suene con volumen máximo una y otra vez sobre el escritorio.","score":1},{"id":"d","label":"D","text":"Le hago señas al cliente presencial para que se calle mientras hablo por teléfono.","score":0}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-05',
  'exam-atencion',
  5,
  'situational',
  'Un cliente solicita un reembolso fuera del plazo establecido en la política de garantía. ¿Cómo gestionas la conversación?',
  NULL,
  'Manejo de Reclamos',
  false,
  4,
  '[{"id":"a","label":"A","text":"Escucho su situación con respeto, explico con claridad y amabilidad los términos de la política y le ofrezco las alternativas disponibles (revisión técnica, nota de crédito si aplica o escalamiento formal).","score":4},{"id":"b","label":"B","text":"Le digo secamente \"debía haber leído la letra pequeña del contrato antes de firmar\".","score":0},{"id":"c","label":"C","text":"Le prometo el reembolso inmediato sin consultar con gerencia para terminar rápido la llamada.","score":0},{"id":"d","label":"D","text":"Dejo de responderle sus mensajes para que desista del reclamo.","score":0}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-06',
  'exam-atencion',
  6,
  'situational',
  '¿Qué demuestra verdadera ESCUCHA ACTIVA durante una llamada o reunión con un cliente?',
  NULL,
  'Escucha Activa',
  false,
  4,
  '[{"id":"a","label":"A","text":"Tomar notas de puntos clave, no interrumpir, parafrasear lo entendido (\"Si comprendí bien, su prioridad principal es...\") y validar antes de proponer.","score":4},{"id":"b","label":"B","text":"Pensar en mi siguiente argumento mientras el cliente habla para contestarle en el mismo segundo que pause.","score":1},{"id":"c","label":"C","text":"Asentir diciendo \"sí, sí, ajá\" mientras reviso otros chats en la pantalla.","score":0},{"id":"d","label":"D","text":"Hablar el 80% del tiempo para demostrar que domino el tema.","score":0}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-07',
  'exam-atencion',
  7,
  'situational',
  'Un cliente ya realizó su compra y recibió el producto/servicio hace 7 días. ¿Cuál es el valor de hacer una llamada o mensaje de postventa?',
  NULL,
  'Fidelizacion',
  false,
  4,
  '[{"id":"a","label":"A","text":"Confirmar su satisfacción real, detectar a tiempo cualquier inconveniente, fortalecer la relación de confianza y abrir la puerta a recompras y referidos.","score":4},{"id":"b","label":"B","text":"No tiene sentido escribirle si no ha llamado a quejarse; mejor no despertar reclamos.","score":0},{"id":"c","label":"C","text":"Solo sirve para presionarlo a comprar otro producto inmediatamente.","score":1},{"id":"d","label":"D","text":"Esa tarea corresponde únicamente al área de cobranzas.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-08',
  'exam-atencion',
  8,
  'situational',
  'Te ves obligada a transferir a un cliente a otra área (facturación o soporte) porque solo ellos tienen acceso al sistema requerido. ¿Cuál es el protocolo ideal?',
  NULL,
  'Experiencia del Cliente',
  false,
  4,
  '[{"id":"a","label":"A","text":"Explico al cliente por qué lo derivo, le doy el nombre de la persona o área, transfiero el caso con un resumen previo para que no tenga que repetir todo desde cero y verifico que sea atendido.","score":4},{"id":"b","label":"B","text":"Le paso un número de teléfono genérico y le digo que vuelva a llamar ahí y explique su problema.","score":1},{"id":"c","label":"C","text":"Lo transfiero sin avisarle mientras está hablando.","score":0},{"id":"d","label":"D","text":"Le digo que esa área casi nunca contesta, que tenga paciencia.","score":0}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-09',
  'exam-atencion',
  9,
  'situational',
  'Un cliente escribe fuera de tu horario laboral (10:30 p. m.) haciendo una consulta comercial. Al iniciar tu jornada a las 8:30 a. m. del día siguiente, ¿qué haces?',
  NULL,
  'Etiqueta Digital',
  false,
  4,
  '[{"id":"a","label":"A","text":"Lo atiendo con prioridad a primera hora, saludándolo cordialmente, agradeciendo su mensaje y respondiendo de forma completa y ágil.","score":4},{"id":"b","label":"B","text":"Le reprocho amablemente que no debe escribir a esas horas de la noche.","score":0},{"id":"c","label":"C","text":"Lo dejo para la tarde porque escribió fuera de horario.","score":1},{"id":"d","label":"D","text":"Le mando solo un \"Buenos días\" sin responder su consulta.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-10',
  'exam-atencion',
  10,
  'situational',
  'Un cliente se equivocó al llenar los datos de su pedido y ahora tiene un problema. ¿Cómo se lo comunicas?',
  NULL,
  'Comunicacion Efectiva',
  false,
  4,
  '[{"id":"a","label":"A","text":"Sin culparlo ni hacerlo sentir mal, le muestro el dato registrado con amabilidad y le indico los pasos rápidos para corregirlo hoy mismo.","score":4},{"id":"b","label":"B","text":"Le reenvío captura subrayada en rojo diciendo \"como puede ver, usted se equivocó\".","score":0},{"id":"c","label":"C","text":"Le digo que no es responsabilidad de la empresa y que deberá hacer una compra nueva.","score":0},{"id":"d","label":"D","text":"Le pido que revise mejor la próxima vez antes de ayudarlo.","score":1}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-11',
  'exam-atencion',
  11,
  'situational',
  'Un cliente muy satisfecho te felicita por la excelente atención brindada. ¿Qué oportunidad profesional puedes aprovechar de manera elegante?',
  NULL,
  'Fidelizacion',
  false,
  4,
  '[{"id":"a","label":"A","text":"Agradecer sinceramente su confianza, reiterar mi disponibilidad futura e invitarlo sutilmente a compartir una reseña o referirnos con colegas o conocidos que puedan necesitar el mismo servicio.","score":4},{"id":"b","label":"B","text":"Responder únicamente con un emoji de pulgar arriba.","score":1},{"id":"c","label":"C","text":"Pedirle de inmediato que me pase 10 teléfonos de sus amigos.","score":1},{"id":"d","label":"D","text":"Agradecer cordialmente y cerrar la conversación sin volver a hacer seguimiento.","score":3}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'atc-12',
  'exam-atencion',
  12,
  'situational',
  'Prometiste llamar a un cliente a las 3:00 p. m. con una respuesta de operaciones, pero a las 2:50 p. m. todavía no tienes la confirmación final. ¿Qué haces?',
  NULL,
  'Experiencia del Cliente',
  false,
  4,
  '[{"id":"a","label":"A","text":"Lo contacto a las 3:00 p. m. puntualmente para cumplir mi palabra, informarle el avance real de su gestión y confirmar el nuevo horario exacto en que le daré la resolución definitiva.","score":4},{"id":"b","label":"B","text":"No lo llamo hasta el día siguiente cuando ya tenga la respuesta completa.","score":1},{"id":"c","label":"C","text":"Le digo que no pude llamarlo porque tuve demasiado trabajo con otros clientes.","score":0},{"id":"d","label":"D","text":"Espero a que el cliente llame a preguntar.","score":0}]'::jsonb,
  NULL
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

-- >>> Evaluación de Ética Profesional, Integridad y Confiabilidad (12 preguntas)
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-01',
  'exam-etica',
  1,
  'situational',
  'Falta un día para cerrar el mes y te falta una venta para ganar un bono importante. Un cliente pregunta si el servicio incluye una cobertura que en realidad NO está incluida. ¿Qué haces?',
  NULL,
  'Veracidad Comercial',
  false,
  4,
  '[{"id":"a","label":"A","text":"Le aclaro con total transparencia qué incluye y qué no incluye el plan, y le explico las alternativas reales disponibles aunque arriesgue el cierre inmediato.","score":4},{"id":"b","label":"B","text":"Le doy una respuesta ambigua diciendo \"no se preocupe, casi siempre lo cubrimos\" para no frenar la firma.","score":1,"red_flag":true},{"id":"c","label":"C","text":"Le digo que sí lo incluye para cerrar el mes y luego, si llega a reclamar, le digo que fue un malentendido del área técnica.","score":0,"red_flag":true},{"id":"d","label":"D","text":"Le indico que debo consultarlo con mi supervisor y le confirmo por escrito exactamente el alcance antes de facturar.","score":3}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-02',
  'exam-etica',
  2,
  'situational',
  'Un excompañero que ahora trabaja en la competencia te ofrece una comisión personal si le compartes la lista de clientes a los que nuestra empresa no logró cerrar el mes pasado.',
  NULL,
  'Confidencialidad',
  false,
  4,
  '[{"id":"a","label":"A","text":"Rechazo rotundamente la propuesta porque la base de datos es propiedad confidencial de la empresa e informo el intento a mi jefatura.","score":4},{"id":"b","label":"B","text":"Rechazo la oferta por respeto a la empresa, aunque prefiero no comentarlo con nadie para evitar problemas.","score":3},{"id":"c","label":"C","text":"Le paso solo algunos contactos antiguos que ya dijeron que no, porque la empresa igualmente no les va a vender.","score":0,"red_flag":true},{"id":"d","label":"D","text":"Lo pienso y le digo que me vuelva a preguntar cuando yo ya no trabaje en la empresa.","score":1,"red_flag":true}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-03',
  'exam-etica',
  3,
  'situational',
  'Te das cuenta de que el sistema de facturación cometió un error y le cobró de menos a un cliente recurrente, quien aún no lo ha notado.',
  NULL,
  'Honestidad Financiera',
  false,
  4,
  '[{"id":"a","label":"A","text":"Reporto inmediatamente el error a administración y coordino con ellos cómo regularizarlo de manera cordial y transparente con el cliente.","score":4},{"id":"b","label":"B","text":"Lo dejo pasar para que el cliente quede contento con el precio bajo y me vuelva a comprar el próximo mes.","score":0,"red_flag":true},{"id":"c","label":"C","text":"Aviso a mi supervisor solo si la diferencia supera un monto grande; si es pequeña prefiero no molestar.","score":2},{"id":"d","label":"D","text":"Le comento al cliente que le conseguí un descuento especial para quedar bien yo personalmente.","score":0,"red_flag":true}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-04',
  'exam-etica',
  4,
  'situational',
  'Una compañera de tu equipo te pide que registres en el CRM llamadas que ella no realizó porque tuvo un contratiempo personal y quiere cumplir el mínimo diario.',
  NULL,
  'Integridad Operativa',
  false,
  4,
  '[{"id":"a","label":"A","text":"Le explico con empatía que no puedo falsear registros en el CRM, pero le ofrezco ayudarla a organizar sus llamadas reales o sugerirle que informe a su líder.","score":4},{"id":"b","label":"B","text":"Le hago el favor solo esta vez por compañerismo, advirtiéndole que no se repita.","score":1,"red_flag":true},{"id":"c","label":"C","text":"Lo hago sin problema; al final lo importante es apoyarnos entre compañeras para que no nos llamen la atención.","score":0,"red_flag":true},{"id":"d","label":"D","text":"Me niego sin dar explicaciones y corto el trato con ella.","score":2}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-05',
  'exam-etica',
  5,
  'situational',
  'Un cliente importante te ofrece un regalo costoso o un pago en efectivo "por fuera" a cambio de aplicarle un descuento adicional que no está autorizado para su volumen de compra.',
  NULL,
  'Antisoborno',
  false,
  4,
  '[{"id":"a","label":"A","text":"Rechazo cortés pero firmemente el ofrecimiento, explico las políticas comerciales vigentes y notifico la situación a mi jefatura.","score":4},{"id":"b","label":"B","text":"Rechazo el dinero, pero busco la forma de aplicarle el descuento sin autorización para no perderlo como cliente.","score":1,"red_flag":true},{"id":"c","label":"C","text":"Acepto el detalle si no perjudica directamente la meta de la empresa.","score":0,"red_flag":true},{"id":"d","label":"D","text":"Rechazo el ofrecimiento personal y le indico qué volumen o condiciones oficiales necesita para acceder a un descuento formal.","score":4}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-06',
  'exam-etica',
  6,
  'situational',
  'Cometiste un error al redactar la fecha de entrega en una cotización ya aceptada por el cliente. Si no dices nada ahora, el problema explotará en cinco días.',
  NULL,
  'Responsabilidad Etica',
  false,
  4,
  '[{"id":"a","label":"A","text":"Asumo el error de inmediato ante mi supervisor, verifico opciones reales con operaciones y contacto hoy mismo al cliente con una solución honesta.","score":4},{"id":"b","label":"B","text":"Espero a que llegue el día de la entrega con la esperanza de que el cliente no tenga tanta urgencia.","score":1,"red_flag":true},{"id":"c","label":"C","text":"Le digo al cliente que el área de logística sufrió un retraso inesperado para que no piense que fue mi error.","score":0,"red_flag":true},{"id":"d","label":"D","text":"Informo a mi supervisor para que él hable con el cliente y asuma la explicación.","score":2}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-07',
  'exam-etica',
  7,
  'situational',
  'Descubres que un prospecto que estás cerrando ya venía siendo atendido activamente desde hace una semana por otra asesora de tu equipo, quien hoy está de permiso médico.',
  NULL,
  'Lealtad de Equipo',
  false,
  4,
  '[{"id":"a","label":"A","text":"Atiendo la consulta urgente del cliente con excelente servicio, respeto la asignación de mi compañera y coordino con jefatura según la política interna de comisiones.","score":4},{"id":"b","label":"B","text":"Lo cierro rápidamente a mi nombre aprovechando que mi compañera no está conectada.","score":0,"red_flag":true},{"id":"c","label":"C","text":"No atiendo al cliente y le digo que vuelva a escribir cuando regrese su asesora.","score":1},{"id":"d","label":"D","text":"Le pido al cliente que diga que me contactó a mí primero para poder darle mejor atención.","score":0,"red_flag":true}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-08',
  'exam-etica',
  8,
  'situational',
  'Durante una conversación comercial, un cliente te pregunta tu opinión sobre una empresa competidora que conoces bien.',
  NULL,
  'Etica Competitiva',
  false,
  4,
  '[{"id":"a","label":"A","text":"Mantengo un trato respetuoso sin hablar mal de la competencia, y destaco de forma objetiva los diferenciales, garantías y valor agregado de nuestra empresa.","score":4},{"id":"b","label":"B","text":"Le cuento rumores negativos que escuché sobre la competencia para que desconfíe de ellos.","score":0,"red_flag":true},{"id":"c","label":"C","text":"Le digo que la competencia es muy mala y que siempre quedan mal con los clientes.","score":0,"red_flag":true},{"id":"d","label":"D","text":"Le digo que no puedo hablar del tema y cambio bruscamente de conversación.","score":2}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-09',
  'exam-etica',
  9,
  'situational',
  'La empresa te asigna un teléfono corporativo y saldo para gestionar clientes en horario laboral. ¿Cuál es el uso adecuado?',
  NULL,
  'Uso de Recursos',
  false,
  4,
  '[{"id":"a","label":"A","text":"Utilizarlo exclusivamente para fines laborales, resguardar las conversaciones corporativas y respetar las políticas de uso y privacidad.","score":4},{"id":"b","label":"B","text":"Usarlo libremente para negocios personales paralelos siempre que cumpla mis metas.","score":0,"red_flag":true},{"id":"c","label":"C","text":"Usarlo para asuntos laborales y solo en una emergencia personal puntual avisando si corresponde.","score":3},{"id":"d","label":"D","text":"Guardar los contactos de clientes en mi teléfono personal para llevármelos si algún día renuncio.","score":0,"red_flag":true}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-10',
  'exam-etica',
  10,
  'situational',
  'Un cliente adulto mayor o poco familiarizado con contratos está listo para comprar el paquete más caro, aunque tú notas claramente que un plan intermedio cubre el 100% de sus necesidades a menor costo.',
  NULL,
  'Asesoria Honesta',
  false,
  4,
  '[{"id":"a","label":"A","text":"Le explico con claridad las diferencias de ambos planes y le recomiendo honestamente el que realmente se ajusta a su necesidad, priorizando la confianza a largo plazo.","score":4},{"id":"b","label":"B","text":"Le vendo el más caro sin mencionar el plan intermedio porque mi objetivo principal es maximizar la factura de hoy.","score":1,"red_flag":true},{"id":"c","label":"C","text":"Le muestro únicamente el plan más caro y si pregunta por algo más económico recién le muestro el intermedio.","score":2},{"id":"d","label":"D","text":"Le convenzo de que el plan intermedio no sirve para asegurar una comisión más alta.","score":0,"red_flag":true}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-11',
  'exam-etica',
  11,
  'situational',
  'Notas que un proveedor o cliente olvidó cerrar su sesión con datos sensibles en un documento compartido contigo por error.',
  NULL,
  'Confidencialidad',
  false,
  4,
  '[{"id":"a","label":"A","text":"No reviso ni descargo esa información, cierro el acceso y le aviso inmediatamente para que proteja sus datos.","score":4},{"id":"b","label":"B","text":"Reviso rápidamente los precios de su competencia para usarlos a nuestro favor en la negociación.","score":0,"red_flag":true},{"id":"c","label":"C","text":"Ignoro el archivo y no le aviso para no incomodarlo.","score":2},{"id":"d","label":"D","text":"Lo comparto en el chat interno del equipo como curiosidad.","score":0,"red_flag":true}]'::jsonb,
  NULL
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'et-12',
  'exam-etica',
  12,
  'situational',
  '¿Qué principio consideras más determinante para construir una carrera exitosa como Asesora Comercial?',
  NULL,
  'Valores Corporativos',
  false,
  4,
  '[{"id":"a","label":"A","text":"Vender con integridad, cumplir lo prometido y construir relaciones rentables y sostenibles con los clientes.","score":4},{"id":"b","label":"B","text":"Cerrar la mayor cantidad de ventas posibles sin importar qué pase después de que el cliente pague.","score":0,"red_flag":true},{"id":"c","label":"C","text":"Caer bien a los clientes aunque no se logren las metas comerciales de la empresa.","score":2},{"id":"d","label":"D","text":"Buscar vacíos en las reglas de comisiones para ganar más con menos esfuerzo.","score":0,"red_flag":true}]'::jsonb,
  NULL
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

-- >>> Evaluación Práctica de Casos Comerciales y Redacción (Roleplay) (5 preguntas)
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'pra-01',
  'exam-practico',
  1,
  'open_text',
  'CASO 1 — Primer contacto por WhatsApp:
Una persona dejó sus datos en un anuncio de redes sociales preguntando por nuestros servicios, pero solo escribió: "Info y precio". Redacte exactamente el primer mensaje que usted le enviaría para iniciar la conversación, generar confianza y calificar su necesidad.',
  NULL,
  'Prospeccion Escrita',
  false,
  20,
  '[]'::jsonb,
  '{"min_words":25,"keywords":["hola","buen","gusto","ayud","nombre","necesid","opci","plan","cuent","llamad","asesor"],"criteria":["Saludo cálido y profesional presentándose con su nombre","Evita soltar el precio seco o abrumar con texto excesivo","Incluye 1 o 2 preguntas abiertas/guiadas para diagnosticar la necesidad","Llamado a la acción claro y excelente ortografía"],"example_good_answer":"Hola [Nombre], ¡qué gusto saludarte! Soy [Tu Nombre], asesora comercial. Con mucho gusto te brindo información y precios exactos; contamos con varias opciones según lo que necesites. Cuéntame brevemente qué objetivo buscas lograr y para cuándo lo requieres, así te preparo la recomendación ideal."}'::jsonb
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'pra-02',
  'exam-practico',
  2,
  'open_text',
  'CASO 2 — Objeción de precio:
Un prospecto al que le enviaste una cotización responde: "Gracias, pero revisando el mercado encontré otra empresa que me cobra un 20% menos". Redacte la respuesta exacta que le enviaría para defender el valor sin hablar mal de la competencia y mantener viva la negociación.',
  NULL,
  'Defensa de Valor',
  false,
  20,
  '[]'::jsonb,
  '{"min_words":30,"keywords":["entiend","gracias","valor","calidad","garant","respald","compar","incluy","benefic","inversi","alternativ"],"criteria":["Valida la objeción con empatía y sin actitud defensiva","No descalifica ni habla mal de la competencia","Indaga qué incluye la otra oferta y resalta valor, garantía o acompañamiento","Propone un siguiente paso concreto (llamada breve o ajuste de alcance)"],"example_good_answer":"Agradezco mucho que me lo comentes con transparencia. Es totalmente válido comparar opciones antes de invertir. Para asegurarnos de comparar en igualdad de condiciones, ¿podrías comentarme qué garantía y soporte postventa incluye esa propuesta? En nuestro caso el precio refleja respaldo completo, acompañamiento personalizado y garantía directa. Si gustas, revisamos juntos en 5 minutos el alcance para ajustarlo a tu presupuesto sin sacrificar resultados."}'::jsonb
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'pra-03',
  'exam-practico',
  3,
  'open_text',
  'CASO 3 — Pitch de presentación y cierre de reunión:
Imagine que tiene 30 segundos en una llamada telefónica con un gerente ocupado que dice "Tengo un minuto, dígame rápido de qué se trata". Escriba exactamente qué le diría para captar su interés y lograr agendar una reunión formal.',
  NULL,
  'Persuasion y Cierre',
  false,
  20,
  '[]'::jsonb,
  '{"min_words":25,"keywords":["tiempo","ayud","resultad","ahorr","benefic","reuni","minut","jueves","martes","mañana","agenda"],"criteria":["Respeta explícitamente el tiempo del gerente","Comunica una propuesta de valor orientada a resultados/beneficios concretos","Cierra con una pregunta de alternativa horaria para agendar la cita"],"example_good_answer":"Aprecio mucho su minuto. Le llamo porque ayudamos a empresas de su sector a optimizar costos y mejorar sus resultados comerciales con implementación ágil y soporte garantizado. No quiero quitarle más tiempo ahora; ¿le funciona mejor si revisamos en 15 minutos cómo aplicaría a su equipo este martes a las 10:00 a. m. o el miércoles a las 3:00 p. m.?"}'::jsonb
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'pra-04',
  'exam-practico',
  4,
  'open_text',
  'CASO 4 — Correo de manejo de reclamo:
Un cliente importante escribe un correo molesto porque su pedido lleva 24 horas de retraso y amenaza con cancelar futuras compras. Redacte el correo profesional de respuesta (incluyendo Asunto) para calmar la situación, asumir responsabilidad y retener al cliente.',
  NULL,
  'Gestion de Crisis',
  false,
  20,
  '[]'::jsonb,
  '{"min_words":35,"keywords":["asunto","estimad","disculp","priorid","soluci","entreg","seguimient","compromis","atentamente","confirm"],"criteria":["Incluye un Asunto claro y ejecutivo","Asume responsabilidad y ofrece disculpas genuinas sin excusas","Presenta plan de acción concreto, horario de entrega y seguimiento personal","Cierre profesional que reafirma el compromiso con la relación comercial"],"example_good_answer":"Asunto: Seguimiento prioritario a su pedido — Solución en curso\n\nEstimado/a [Cliente],\n\nReciba un cordial saludo. Lamento sinceramente el retraso de 24 horas en su entrega y comprendo plenamente el impacto en su operación. Ya escalé su caso con máxima prioridad al equipo de logística para garantizar el despacho hoy mismo antes de las 4:00 p. m. Personalmente le enviaré la confirmación de salida y el seguimiento hasta que lo reciba a conformidad.\n\nQuedo a su entera disposición en mi línea directa.\nAtentamente, [Nombre]."}'::jsonb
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
INSERT INTO public.questions (id, exam_id, order_index, question_type, prompt, context, dimension, reverse_scored, points, options, rubric)
VALUES (
  'pra-05',
  'exam-practico',
  5,
  'open_text',
  'CASO 5 — Motivación, logros y manejo de la frustración:
Cuéntenos brevemente: ¿Por qué desea desempeñarse como Asesora Comercial en nuestra empresa, cuál ha sido un logro comercial o personal del que se sienta orgullosa y cómo maneja una semana en la que las ventas no salen como esperaba?',
  NULL,
  'Motivacion y Madurez',
  false,
  20,
  '[]'::jsonb,
  '{"min_words":40,"keywords":["meta","client","crec","aprend","logr","esfuerz","estrateg","resilien","objetiv","equip","mejor"],"criteria":["Expresa motivación genuina hacia el rol comercial y orientación a metas","Relata un logro concreto con claridad","Demuestra autocrítica constructiva y plan de acción frente a semanas difíciles"],"example_good_answer":"Me apasiona el área comercial porque combina relación humana, asesoría y crecimiento por resultados. En mi experiencia anterior logré superar mi meta trimestral en un 120% reactivando clientes inactivos mediante seguimiento disciplinado. Cuando tengo una semana difícil, reviso mis métricas, pido retroalimentación, ajusto mi discurso y aumento mi volumen de prospección con actitud positiva."}'::jsonb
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

-- Verificación final
SELECT
  (SELECT count(*) FROM public.hr_admins) AS administradores,
  (SELECT count(*) FROM public.positions) AS vacantes,
  (SELECT count(*) FROM public.exams) AS examenes,
  (SELECT count(*) FROM public.questions) AS preguntas_cargadas;
