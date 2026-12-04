import type {
  CandidateFullDossier,
  DiagnosticReport,
  DiscTrait,
  Exam,
  ExamAnswerInput,
  ExamAnswerRecord,
  ExamAttempt,
  ExamInterpretation,
  Question,
  RecommendationLevel,
} from '../types/index.ts';
import { CATEGORY_LABELS, RECOMMENDATION_LABELS } from './seedData.ts';

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function scoreOpenEndedAnswer(question: Question, textAnswer: string): number {
  const clean = (textAnswer || '').trim();
  if (!clean) return 0;

  const words = clean.split(/\s+/).filter(Boolean);
  const minWords = question.rubric?.min_words ?? 25;
  const keywords = question.rubric?.keywords ?? [];
  const maxPoints = question.points || 20;

  // 1. Length adequacy (up to 40% of score)
  const lengthRatio = Math.min(1, words.length / Math.max(10, minWords));
  const lengthScore = lengthRatio * 0.4;

  // 2. Relevant commercial/communication keywords (up to 40% of score)
  const normalized = normalizeText(clean);
  let matchedKeywords = 0;
  for (const kw of keywords) {
    if (normalized.includes(normalizeText(kw))) {
      matchedKeywords += 1;
    }
  }
  const targetMatches = Math.min(4, Math.max(2, Math.ceil(keywords.length * 0.35)));
  const keywordScore = keywords.length > 0 ? Math.min(1, matchedKeywords / targetMatches) * 0.4 : 0.3;

  // 3. Formatting & professional structure (up to 20% of score)
  let structureScore = 0;
  if (/[A-ZÁÉÍÓÚÑ]/.test(clean[0] || '')) structureScore += 0.06;
  if (/[.!?]/.test(clean)) structureScore += 0.07;
  if (clean !== clean.toUpperCase()) structureScore += 0.07; // Penalizes ALL CAPS shouting

  const totalRatio = Math.min(1, lengthScore + keywordScore + structureScore);
  return Math.round(totalRatio * maxPoints * 10) / 10;
}

export interface ScoredExamResult {
  raw_score: number;
  max_score: number;
  percentage: number;
  dimension_scores: Record<string, number>;
  interpretation: ExamInterpretation;
  manual_review_pending: boolean;
  graded_answers: ExamAnswerRecord[];
}

export function evaluateExamAttempt(
  exam: Exam,
  answersInput: ExamAnswerInput[],
  existingManualGrades?: Record<string, { manual_score?: number | null; grader_notes?: string | null }>
): ScoredExamResult {
  const questions = exam.questions ?? [];
  const answerMap = new Map<string, ExamAnswerInput>();
  for (const ans of answersInput) {
    answerMap.set(ans.question_id, ans);
  }

  const gradedAnswers: ExamAnswerRecord[] = [];
  const redFlags: string[] = [];

  // =========================================================================
  // SPECIAL ENGINE 1: BIG FIVE PERSONALITY + SINCERITY SCALE
  // =========================================================================
  if (exam.category === 'personalidad') {
    const dimTotals: Record<string, { sum: number; max: number }> = {};

    for (const q of questions) {
      const ans = answerMap.get(q.id);
      const rawVal = ans?.likert_value ?? 0;
      let scored = 0;
      if (rawVal >= 1 && rawVal <= 5) {
        scored = q.reverse_scored ? 6 - rawVal : rawVal;
      }

      const dim = q.dimension || 'General';
      if (!dimTotals[dim]) dimTotals[dim] = { sum: 0, max: 0 };
      dimTotals[dim].sum += scored;
      dimTotals[dim].max += 5;

      gradedAnswers.push({
        question_id: q.id,
        likert_value: ans?.likert_value ?? null,
        selected_option_id: ans?.likert_value ? String(ans.likert_value) : null,
        auto_score: scored,
        max_points: 5,
      });
    }

    const dimPercentages: Record<string, number> = {};
    for (const [dim, val] of Object.entries(dimTotals)) {
      dimPercentages[dim] = val.max > 0 ? Math.round((val.sum / val.max) * 100) : 0;
    }

    // Commercial fit weighted across the 5 OCEAN traits (Sinceridad is control scale, not directly mixed)
    const ext = dimPercentages['Extraversion'] ?? 0;
    const ama = dimPercentages['Amabilidad'] ?? 0;
    const res = dimPercentages['Responsabilidad'] ?? 0;
    const est = dimPercentages['Estabilidad Emocional'] ?? 0;
    const ape = dimPercentages['Apertura'] ?? 0;
    const sincerity = dimPercentages['Sinceridad'] ?? 100;

    const commercialFit = Math.round(ext * 0.25 + res * 0.25 + est * 0.2 + ama * 0.15 + ape * 0.15);
    const sincerityAlert = sincerity < 48;

    const strengths: string[] = [];
    const risks: string[] = [];
    if (ext >= 75) strengths.push('Alta iniciativa social y energía para prospectar nuevos clientes.');
    else if (ext < 55) risks.push('Perfil reservado; puede costarle iniciar contactos en frío.');
    if (res >= 75) strengths.push('Fuerte disciplina, seguimiento estructurado y orientación a metas.');
    else if (res < 60) risks.push('Riesgo de desorden administrativo o falta de constancia en CRM.');
    if (est >= 75) strengths.push('Excelente manejo del rechazo comercial y calma bajo presión.');
    else if (est < 60) risks.push('Sensibilidad elevada frente al rechazo o presión de cierre de mes.');
    if (ama >= 75) strengths.push('Trato cálido, empático y colaborativo con clientes y equipo.');
    if (ape >= 75) strengths.push('Alta adaptabilidad a nuevos productos, herramientas y estrategias.');
    if (sincerityAlert) {
      risks.push(
        `Alerta en Escala de Sinceridad (${sincerity}%): tendencia a dar respuestas excesivamente idealizadas (deseabilidad social). Profundizar en entrevista.`
      );
      redFlags.push(`Escala de Sinceridad baja (${sincerity}%) en test Big Five`);
    }

    const level = scoreToLevel(commercialFit);
    return {
      raw_score: commercialFit,
      max_score: 100,
      percentage: commercialFit,
      dimension_scores: dimPercentages,
      manual_review_pending: false,
      graded_answers: gradedAnswers,
      interpretation: {
        level,
        summary: `Perfil Big Five con un ajuste comercial del ${commercialFit}%. Destaca especialmente en ${findTopDimension(dimPercentages, ['Sinceridad'])}, con índice de sinceridad del ${sincerity}%.`,
        strengths,
        risks,
        sincerity_score: sincerity,
        sincerity_alert: sincerityAlert,
        red_flags: redFlags,
      },
    };
  }

  // =========================================================================
  // SPECIAL ENGINE 2: DISC BEHAVIORAL PROFILE (MOST / LEAST FORCED CHOICE)
  // =========================================================================
  if (exam.category === 'disc') {
    const counts: Record<DiscTrait, number> = { D: 0, I: 0, S: 0, C: 0 };
    const totalBlocks = Math.max(1, questions.length);

    for (const q of questions) {
      const ans = answerMap.get(q.id);
      const most = ans?.disc_most_trait ?? null;
      const least = ans?.disc_least_trait ?? null;

      if (most && counts[most] !== undefined) counts[most] += 2;
      if (least && counts[least] !== undefined) counts[least] -= 1;

      gradedAnswers.push({
        question_id: q.id,
        disc_most_trait: most,
        disc_least_trait: least,
        auto_score: most && least ? 4 : most || least ? 2 : 0,
        max_points: 4,
      });
    }

    // Normalize each trait to 0-100 scale (range is roughly -totalBlocks to +2*totalBlocks)
    const normalized: Record<DiscTrait, number> = { D: 0, I: 0, S: 0, C: 0 };
    (['D', 'I', 'S', 'C'] as DiscTrait[]).forEach((trait) => {
      // Base midpoint around 35, shifted by actual selections
      const pct = Math.round(((counts[trait] + totalBlocks) / (3 * totalBlocks)) * 100);
      normalized[trait] = Math.max(5, Math.min(100, pct));
    });

    const sortedTraits = (['D', 'I', 'S', 'C'] as DiscTrait[]).sort(
      (a, b) => normalized[b] - normalized[a]
    );
    const primary = sortedTraits[0];
    const secondary = sortedTraits[1];
    const archetype = getDiscArchetype(primary, secondary);

    // Commercial advisor fit: Influence (I) + Dominance (D) are primary drivers, with healthy S/C balance
    const iScore = normalized.I;
    const dScore = normalized.D;
    const sScore = normalized.S;
    const cScore = normalized.C;
    const commercialDiscFit = Math.min(
      100,
      Math.max(
        40,
        Math.round(iScore * 0.4 + dScore * 0.32 + sScore * 0.16 + cScore * 0.12 + 24)
      )
    );

    const strengths: string[] = [];
    const risks: string[] = [];
    if (primary === 'I' || secondary === 'I') {
      strengths.push('Alta capacidad de persuasión, carisma y conexión rápida con prospectos (Factor I).');
    }
    if (primary === 'D' || secondary === 'D') {
      strengths.push('Fuerte orientación a metas, cierre decidido e impulso competitivo (Factor D).');
    }
    if (primary === 'S' || secondary === 'S') {
      strengths.push('Excelente trato relacional, paciencia y fidelización de cartera (Factor S).');
    }
    if (primary === 'C' || secondary === 'C') {
      strengths.push('Precisión en cotizaciones, análisis técnico y cumplimiento de políticas (Factor C).');
    }
    if (normalized.I < 35 && normalized.D < 35) {
      risks.push('Bajo impulso proactivo de venta; perfil más orientado a soporte operativo que a prospección activa.');
    }
    if (normalized.C < 25) {
      risks.push('Puede requerir acompañamiento para mantener orden estricto en CRM y detalles de cotización.');
    }

    return {
      raw_score: commercialDiscFit,
      max_score: 100,
      percentage: commercialDiscFit,
      dimension_scores: normalized,
      manual_review_pending: false,
      graded_answers: gradedAnswers,
      interpretation: {
        level: scoreToLevel(commercialDiscFit),
        archetype: `${primary}-${secondary}: ${archetype}`,
        summary: `Estilo conductual predominante ${primary}-${secondary} (${archetype}). Ajuste estimado del ${commercialDiscFit}% al rol de Asesora Comercial.`,
        strengths,
        risks,
      },
    };
  }

  // =========================================================================
  // STANDARD ENGINES: LIKERT (IE), MULTIPLE CHOICE, SITUATIONAL (SJT), OPEN TEXT
  // =========================================================================
  let rawTotal = 0;
  let maxTotal = 0;
  const dimTotals: Record<string, { sum: number; max: number }> = {};
  let hasOpenQuestions = false;
  let anyPendingManualReview = false;

  for (const q of questions) {
    const ans = answerMap.get(q.id);
    const dim = q.dimension || 'General';
    if (!dimTotals[dim]) dimTotals[dim] = { sum: 0, max: 0 };

    let autoScore = 0;
    const maxPts = q.points || 1;
    let manualScore: number | null = null;
    let graderNotes: string | null = null;

    if (q.question_type === 'likert') {
      const val = ans?.likert_value ?? 0;
      if (val >= 1 && val <= 5) {
        autoScore = q.reverse_scored ? 6 - val : val;
      }
      gradedAnswers.push({
        question_id: q.id,
        likert_value: ans?.likert_value ?? null,
        selected_option_id: ans?.likert_value ? String(ans.likert_value) : null,
        auto_score: autoScore,
        max_points: maxPts,
      });
    } else if (q.question_type === 'multiple_choice' || q.question_type === 'situational') {
      const selectedOpt = q.options.find((o) => o.id === ans?.selected_option_id);
      if (selectedOpt) {
        autoScore = selectedOpt.score;
        if (selectedOpt.red_flag) {
          redFlags.push(`Alerta ética/criterio en "${exam.short_title}" (Pregunta ${q.order_index})`);
        }
      }
      gradedAnswers.push({
        question_id: q.id,
        selected_option_id: ans?.selected_option_id ?? null,
        auto_score: autoScore,
        max_points: maxPts,
      });
    } else if (q.question_type === 'open_text') {
      hasOpenQuestions = true;
      autoScore = scoreOpenEndedAnswer(q, ans?.text_answer || '');
      const existingGrade = existingManualGrades?.[q.id];
      if (existingGrade && existingGrade.manual_score !== undefined && existingGrade.manual_score !== null) {
        manualScore = existingGrade.manual_score;
        graderNotes = existingGrade.grader_notes ?? null;
      } else {
        anyPendingManualReview = true;
      }

      gradedAnswers.push({
        question_id: q.id,
        text_answer: ans?.text_answer ?? '',
        auto_score: autoScore,
        manual_score: manualScore,
        grader_notes: graderNotes,
        max_points: maxPts,
      });
    }

    const effectiveScore = manualScore !== null ? manualScore : autoScore;
    rawTotal += effectiveScore;
    maxTotal += maxPts;
    dimTotals[dim].sum += effectiveScore;
    dimTotals[dim].max += maxPts;
  }

  const percentage = maxTotal > 0 ? Math.round((rawTotal / maxTotal) * 100) : 0;
  const dimensionScores: Record<string, number> = {};
  for (const [dim, val] of Object.entries(dimTotals)) {
    dimensionScores[dim] = val.max > 0 ? Math.round((val.sum / val.max) * 100) : 0;
  }

  const strengths: string[] = [];
  const risks: string[] = [];

  for (const [dim, score] of Object.entries(dimensionScores)) {
    if (score >= 80) strengths.push(`Dominio sobresaliente en ${dim} (${score}%).`);
    else if (score < 60) risks.push(`Oportunidad de refuerzo en ${dim} (${score}%).`);
  }

  if (redFlags.length > 0) {
    risks.unshift(
      `Se detectaron ${redFlags.length} respuesta(s) con alerta crítica de integridad o ética profesional.`
    );
  }

  const level = scoreToLevel(percentage);
  const summary = hasOpenQuestions
    ? anyPendingManualReview
      ? `Puntaje preliminar automático del ${percentage}% (evaluación heurística de redacción y estructura). Pendiente validación manual de RRHH.`
      : `Calificación final validada por RRHH: ${percentage}% en casos prácticos comerciales.`
    : `Desempeño ${level.toLowerCase()} (${percentage}%) en ${exam.short_title}. ${
        percentage >= exam.passing_score
          ? 'Cumple el estándar esperado para el puesto.'
          : 'Por debajo del umbral objetivo establecido para el cargo.'
      }`;

  return {
    raw_score: Math.round(rawTotal * 10) / 10,
    max_score: maxTotal,
    percentage,
    dimension_scores: dimensionScores,
    manual_review_pending: anyPendingManualReview,
    graded_answers: gradedAnswers,
    interpretation: {
      level,
      summary,
      strengths: strengths.slice(0, 4),
      risks: risks.slice(0, 4),
      red_flags: redFlags,
    },
  };
}

export function scoreToLevel(pct: number): ExamInterpretation['level'] {
  if (pct >= 88) return 'Sobresaliente';
  if (pct >= 76) return 'Alto';
  if (pct >= 64) return 'Adecuado';
  if (pct >= 50) return 'En Desarrollo';
  return 'Bajo';
}

function findTopDimension(dims: Record<string, number>, exclude: string[] = []): string {
  let bestKey = 'equilibrio general';
  let bestVal = -1;
  for (const [k, v] of Object.entries(dims)) {
    if (exclude.includes(k)) continue;
    if (v > bestVal) {
      bestVal = v;
      bestKey = k;
    }
  }
  return `${bestKey} (${bestVal}%)`;
}

export function getDiscArchetype(primary: DiscTrait, secondary: DiscTrait): string {
  const key = `${primary}-${secondary}`;
  const map: Record<string, string> = {
    'I-D': 'Persuasiva Orientada a Resultados (Ideal Ventas)',
    'D-I': 'Impulsora Comercial y Cerradora (Ideal Ventas)',
    'I-S': 'Asesora Relacional y Fidelizadora',
    'S-I': 'Asesora Empática de Servicio y Retención',
    'D-C': 'Estratega Comercial Orientada a Metas y Precisión',
    'C-D': 'Analítica Orientada a Logros',
    'I-C': 'Comunicadora Consultiva y Estructurada',
    'C-I': 'Consultora Técnica Persuasiva',
    'D-S': 'Ejecutiva Firme y Constante',
    'S-D': 'Constante con Empuje a Resultados',
    'S-C': 'Especialista Metódica en Atención y Procesos',
    'C-S': 'Analítica Confiable de Soporte y Calidad',
  };
  return map[key] || 'Perfil Conductual Equilibrado';
}

export function buildDiagnosticReport(dossier: CandidateFullDossier): DiagnosticReport {
  const { position, exams, attempts } = dossier;
  const attemptByExam = new Map<string, ExamAttempt>();
  for (const att of attempts) {
    if (att.status !== 'en_progreso') {
      attemptByExam.set(att.exam_id, att);
    }
  }

  const weightMap = new Map<string, number>();
  if (position.position_exams && position.position_exams.length > 0) {
    for (const link of position.position_exams) {
      weightMap.set(link.exam_id, link.weight);
    }
  }

  let weightedSum = 0;
  let totalWeightCovered = 0;
  let completedCount = 0;
  let totalTabSwitches = 0;
  let totalCopyAttempts = 0;
  let proctorTerminatedCount = 0;
  let totalPhoneDetections = 0;
  let totalDurationSeconds = 0;

  const strengths: string[] = [];
  const improvementAreas: string[] = [];
  const alerts: string[] = [];
  const interviewQuestions: string[] = [];

  let bigFiveScores: Record<string, number> | null = null;
  let sincerityScore: number | null = null;
  let discScores: Record<DiscTrait, number> | null = null;
  let discArchetype: string | null = null;
  let ethicsScore: number | null = null;
  let ethicsRedFlags = 0;

  const radarData: DiagnosticReport['radarData'] = [];

  for (const exam of exams) {
    const attempt = attemptByExam.get(exam.id);
    const weight = weightMap.get(exam.id) ?? exam.default_weight ?? 10;
    const ideal = position.ideal_profile?.[exam.category] ?? 80;

    if (attempt) {
      completedCount += 1;
      weightedSum += attempt.percentage * weight;
      totalWeightCovered += weight;
      totalTabSwitches += attempt.tab_switches || 0;
      totalCopyAttempts += attempt.copy_attempts || 0;
      totalDurationSeconds += attempt.duration_seconds || 0;

      if ((attempt.tab_switches || 0) >= 2) {
        proctorTerminatedCount += 1;
        alerts.push(
          `Cierre automático por infracción reiterada en "${exam.short_title}" (${attempt.tab_switches} incidentes — salida de ventana, cámara bloqueada o desvío prolongado).`
        );
      } else if ((attempt.tab_switches || 0) === 1) {
        alerts.push(
          `Advertencia de supervisión en "${exam.short_title}": se registró 1 incidente (salida de pantalla o pérdida de enfoque).`
        );
      }

      const proc = attempt.interpretation?.proctoring;
      if (proc) {
        if ((proc.phone_detected_events || 0) > 0) {
          totalPhoneDetections += proc.phone_detected_events || 0;
          alerts.push(
            `¡Teléfono celular detectado en cámara (${proc.phone_detected_events} vez/veces) durante "${exam.short_title}"!`
          );
        }
        if (proc.camera_blocked_events > 0) {
          alerts.push(
            `Cámara tapada o bloqueada detectada (${proc.camera_blocked_events} vez/veces) en "${exam.short_title}".`
          );
        }
        if (proc.multiple_faces_events > 0) {
          alerts.push(
            `Presencia de más de una persona en cámara (${proc.multiple_faces_events} detección/es) en "${exam.short_title}".`
          );
        }
        if (proc.face_absent_events >= 2) {
          alerts.push(
            `Rostro cubierto o ausente de cámara (${proc.face_absent_events} evento(s)) en "${exam.short_title}".`
          );
        }
        if (proc.focus_percentage < 75 && proc.total_checks >= 5) {
          alerts.push(
            `Bajo nivel de enfoque frente a la cámara (${proc.focus_percentage}%) en "${exam.short_title}".`
          );
        }
      }

      if (attempt.percentage >= 80) {
        strengths.push(`${exam.short_title}: ${attempt.percentage}% (${attempt.interpretation?.level || 'Alto'}).`);
      } else if (attempt.percentage < exam.passing_score) {
        improvementAreas.push(
          `${exam.short_title}: ${attempt.percentage}% (umbral recomendado: ${exam.passing_score}%).`
        );
      }

      if (exam.category === 'personalidad') {
        bigFiveScores = attempt.dimension_scores || null;
        sincerityScore = attempt.dimension_scores?.['Sinceridad'] ?? null;
        if (sincerityScore !== null && sincerityScore < 48) {
          alerts.push(
            `Sinceridad psicológica baja (${sincerityScore}%): posibles respuestas infladas por deseabilidad social.`
          );
          interviewQuestions.push(
            'Cuéntame sobre una ocasión real en la que cometiste un error importante con un cliente o perdiste la paciencia: ¿qué ocurrió y qué cambiaste después?'
          );
        }
        if ((bigFiveScores?.['Estabilidad Emocional'] ?? 100) < 65) {
          interviewQuestions.push(
            'En ventas comerciales el "no" es frecuente. Describe la última vez que recibiste varios rechazos seguidos y cómo mantuviste tu ritmo.'
          );
        }
      }

      if (exam.category === 'disc') {
        discScores = {
          D: attempt.dimension_scores?.D ?? 0,
          I: attempt.dimension_scores?.I ?? 0,
          S: attempt.dimension_scores?.S ?? 0,
          C: attempt.dimension_scores?.C ?? 0,
        };
        discArchetype = attempt.interpretation?.archetype || null;
      }

      if (exam.category === 'etica') {
        ethicsScore = attempt.percentage;
        ethicsRedFlags = attempt.interpretation?.red_flags?.length ?? 0;
        if (ethicsRedFlags > 0) {
          alerts.push(
            `Alerta crítica de ética e integridad: ${ethicsRedFlags} respuesta(s) de alto riesgo detectadas.`
          );
          interviewQuestions.push(
            'Si te faltara una sola venta para cobrar tu bono mensual y un cliente pide una promesa fuera de política, ¿cómo manejarías esa presión?'
          );
        }
      }

      if (exam.category === 'ventas' && attempt.percentage < 75) {
        interviewQuestions.push(
          'Hagamos un roleplay breve ahora: yo soy un cliente que te dice "tu propuesta está 20% más cara que la competencia". ¿Qué me responderías?'
        );
      }

      if (exam.category === 'calculo' && attempt.percentage < 70) {
        interviewQuestions.push(
          'En el día a día deberás cotizar descuentos, IVA y comisiones rápido: ¿qué herramientas utilizas para evitar errores numéricos en cotizaciones?'
        );
      }

      if (attempt.manual_review_pending) {
        alerts.push(`"${exam.short_title}" tiene respuestas abiertas pendientes de calificación manual por RRHH.`);
      }
    }

    radarData.push({
      area: CATEGORY_LABELS[exam.category] || exam.short_title,
      postulante: attempt ? attempt.percentage : 0,
      perfilIdeal: ideal,
    });
  }

  if (totalCopyAttempts >= 2) {
    alerts.push(
      `Se bloquearon ${totalCopyAttempts} intentos de copiado o pegado de texto durante las evaluaciones.`
    );
  }

  if (proctorTerminatedCount > 0) {
    interviewQuestions.unshift(
      'Durante tu evaluación en línea el sistema detectó salidas de la pantalla de examen. Por favor explícanos qué ocurrió y resolvamos un caso comercial breve en vivo.'
    );
  }

  if (interviewQuestions.length < 3) {
    interviewQuestions.push(
      'Describe una venta difícil que lograste rescatar después de recibir una objeción inicial de precio o tiempo.',
      '¿Cómo organizas tu jornada diaria entre prospección nueva, seguimiento de cotizaciones y atención postventa?',
      '¿Qué meta económica y profesional esperas alcanzar en tus primeros 6 meses como Asesora Comercial?'
    );
  }

  const overallScore =
    totalWeightCovered > 0 ? Math.round(weightedSum / totalWeightCovered) : 0;

  let recommendation: RecommendationLevel = 'pendiente';
  if (completedCount === 0) {
    recommendation = 'pendiente';
  } else if (
    ethicsRedFlags >= 2 ||
    (ethicsScore !== null && ethicsScore < 55) ||
    proctorTerminatedCount >= 2 ||
    totalPhoneDetections >= 2
  ) {
    recommendation = 'no_recomendada';
  } else if (
    overallScore >= 82 &&
    completedCount >= Math.ceil(exams.length * 0.6) &&
    ethicsRedFlags === 0 &&
    proctorTerminatedCount === 0 &&
    totalPhoneDetections === 0
  ) {
    recommendation =
      sincerityScore !== null && sincerityScore < 45 ? 'recomendada_con_reservas' : 'altamente_recomendada';
  } else if (overallScore >= (position.passing_score || 70)) {
    recommendation =
      ethicsRedFlags > 0 || proctorTerminatedCount > 0 || totalPhoneDetections > 0
        ? 'recomendada_con_reservas'
        : 'recomendada';
  } else if (overallScore >= 58) {
    recommendation = 'recomendada_con_reservas';
  } else {
    recommendation = 'no_recomendada';
  }

  return {
    overallScore,
    recommendation,
    recommendationLabel: RECOMMENDATION_LABELS[recommendation]?.label || 'Evaluación Pendiente',
    completedCount,
    totalRequired: exams.length,
    strengths,
    improvementAreas,
    alerts,
    interviewQuestions: interviewQuestions.slice(0, 5),
    bigFiveScores,
    sincerityScore,
    discScores,
    discArchetype,
    radarData,
    totalTabSwitches,
    totalDurationSeconds,
  };
}
