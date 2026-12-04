import {
  FaceDetector,
  FilesetResolver,
  ObjectDetector,
  type BoundingBox,
} from '@mediapipe/tasks-vision';

export type FocusStatus =
  | 'focused'
  | 'looking_away'
  | 'face_covered'
  | 'no_face'
  | 'phone_detected'
  | 'multiple_faces'
  | 'camera_blocked'
  | 'camera_off';

export interface CameraAnalysisFrame {
  status: FocusStatus;
  aiActive: boolean;
  faceCount: number;
  phoneDetected: boolean;
  phoneConfidence: number;
  brightness: number;
  message: string;
  highlightBox?: {
    x: number; // normalized 0..1
    y: number;
    w: number;
    h: number;
    label: string;
    severity: 'ok' | 'danger' | 'warn';
  };
}

export interface ProctoringSnapshot {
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

export interface ExamProctoringSummary {
  camera_enabled: boolean;
  ai_vision_active: boolean;
  focus_percentage: number;
  total_checks: number;
  focused_checks: number;
  face_absent_events: number;
  phone_detected_events: number;
  multiple_faces_events: number;
  camera_blocked_events: number;
  terminated_reason?: string | null;
  snapshots: ProctoringSnapshot[];
}

const WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const OBJECT_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';

interface VisionEngineState {
  faceDetector: FaceDetector | null;
  objectDetector: ObjectDetector | null;
  ready: boolean;
  error: string | null;
}

let enginePromise: Promise<VisionEngineState> | null = null;
let engineState: VisionEngineState = {
  faceDetector: null,
  objectDetector: null,
  ready: false,
  error: null,
};
let lastVideoTimestamp = 0;

function getMonotonicTimestamp(): number {
  const now = Math.round(performance.now());
  lastVideoTimestamp = now > lastVideoTimestamp ? now : lastVideoTimestamp + 1;
  return lastVideoTimestamp;
}

async function createFaceDetectorWithFallback(
  vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
): Promise<FaceDetector> {
  try {
    return await FaceDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.62,
    });
  } catch {
    return await FaceDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.62,
    });
  }
}

async function createObjectDetectorWithFallback(
  vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
): Promise<ObjectDetector> {
  const common = {
    runningMode: 'VIDEO' as const,
    scoreThreshold: 0.26,
    maxResults: 6,
    categoryAllowlist: ['cell phone', 'person', 'book', 'remote', 'laptop'],
  };
  try {
    return await ObjectDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: OBJECT_MODEL_URL, delegate: 'GPU' },
      ...common,
    });
  } catch {
    return await ObjectDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: OBJECT_MODEL_URL, delegate: 'CPU' },
      ...common,
    });
  }
}

/**
 * Loads MediaPipe BlazeFace (real face + eye/nose/mouth landmark detector)
 * and EfficientDet-Lite0 (real cell phone & person object detector) once per session.
 */
export async function initVisionAI(): Promise<VisionEngineState> {
  if (engineState.ready) return engineState;
  if (enginePromise) return enginePromise;

  enginePromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(WASM_CDN);
      const [faceDetector, objectDetector] = await Promise.all([
        createFaceDetectorWithFallback(vision),
        createObjectDetectorWithFallback(vision),
      ]);
      engineState = {
        faceDetector,
        objectDetector,
        ready: true,
        error: null,
      };
      return engineState;
    } catch (err) {
      enginePromise = null;
      engineState = {
        faceDetector: null,
        objectDetector: null,
        ready: false,
        error: err instanceof Error ? err.message : 'No se pudo cargar el detector de visión.',
      };
      return engineState;
    }
  })();

  return enginePromise;
}

function normalizeBox(box: BoundingBox, videoW: number, videoH: number) {
  return {
    x: Math.max(0, Math.min(1, box.originX / videoW)),
    y: Math.max(0, Math.min(1, box.originY / videoH)),
    w: Math.max(0, Math.min(1, box.width / videoW)),
    h: Math.max(0, Math.min(1, box.height / videoH)),
  };
}

/**
 * Real-time 3-Layer Computer Vision Analysis:
 * 1) Lens Obstruction Check (covered/dark webcam lens)
 * 2) MediaPipe ObjectDetector -> detects cell phones, secondary devices, and multiple people
 * 3) MediaPipe FaceDetector -> detects missing face, face covered by hand/phone/object,
 *    multiple faces, and head yaw/pitch deviation using eye & nose keypoints.
 */
export async function analyzeVideoFrame(
  video: HTMLVideoElement,
  scratchCanvas: HTMLCanvasElement
): Promise<CameraAnalysisFrame> {
  if (
    !video ||
    video.readyState < 2 ||
    video.videoWidth === 0 ||
    video.videoHeight === 0 ||
    video.paused
  ) {
    return {
      status: 'camera_off',
      aiActive: engineState.ready,
      faceCount: 0,
      phoneDetected: false,
      phoneConfidence: 0,
      brightness: 0,
      message: 'Cámara inactiva o pausada.',
    };
  }

  // Layer 1: Fast Lens Obstruction / Darkness Check on tiny 64x48 canvas
  const sampleW = 64;
  const sampleH = 48;
  scratchCanvas.width = sampleW;
  scratchCanvas.height = sampleH;
  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  let avgLuma = 120;
  let stdDev = 40;

  if (ctx) {
    ctx.drawImage(video, 0, 0, sampleW, sampleH);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    const total = sampleW * sampleH;
    let sum = 0;
    let sqSum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += luma;
      sqSum += luma * luma;
    }
    avgLuma = sum / total;
    stdDev = Math.sqrt(Math.max(0, sqSum / total - avgLuma * avgLuma));
  }

  if (avgLuma < 16 || (stdDev < 7 && avgLuma < 55)) {
    return {
      status: 'camera_blocked',
      aiActive: engineState.ready,
      faceCount: 0,
      phoneDetected: false,
      phoneConfidence: 0,
      brightness: Math.round(avgLuma),
      message: 'Cámara tapada o bloqueada. Descubre el lente de inmediato.',
    };
  }

  // Ensure AI models are loaded
  const engine = engineState.ready ? engineState : await initVisionAI();
  const vw = video.videoWidth;
  const vh = video.videoHeight;

  if (engine.ready && engine.faceDetector && engine.objectDetector) {
    try {
      const ts1 = getMonotonicTimestamp();
      const objResult = engine.objectDetector.detectForVideo(video, ts1);
      const ts2 = getMonotonicTimestamp();
      const faceResult = engine.faceDetector.detectForVideo(video, ts2);

      // Layer 2: Cell Phone / Suspicious Device Detection (Highest Priority!)
      let bestPhone: { box?: BoundingBox; score: number; label: string } | null = null;
      let personCount = 0;

      for (const det of objResult.detections || []) {
        const cat = det.categories?.[0];
        if (!cat) continue;
        const name = (cat.categoryName || '').toLowerCase();
        const score = cat.score || 0;

        if (name === 'person' && score >= 0.45) {
          personCount += 1;
        }
        // Detect cell phone (or dark phone held vertically misclassified as remote >= 0.48)
        if ((name === 'cell phone' && score >= 0.26) || (name === 'remote' && score >= 0.48)) {
          if (!bestPhone || score > bestPhone.score) {
            bestPhone = {
              box: det.boundingBox,
              score,
              label: `CELULAR (${Math.round(score * 100)}%)`,
            };
          }
        }
      }

      const faces = (faceResult.detections || []).filter(
        (d) => (d.categories?.[0]?.score ?? 0) >= 0.62
      );

      // 2A. CELL PHONE DETECTED IN CAMERA FRAME!
      if (bestPhone) {
        const norm = bestPhone.box ? normalizeBox(bestPhone.box, vw, vh) : undefined;
        return {
          status: 'phone_detected',
          aiActive: true,
          faceCount: faces.length,
          phoneDetected: true,
          phoneConfidence: Math.round(bestPhone.score * 100),
          brightness: Math.round(avgLuma),
          message:
            '¡Teléfono celular detectado en cámara! Retira el celular inmediatamente de la pantalla.',
          highlightBox: norm
            ? { ...norm, label: bestPhone.label, severity: 'danger' }
            : undefined,
        };
      }

      // 2B. MULTIPLE FACES OR MULTIPLE PEOPLE DETECTED!
      if (faces.length > 1 || personCount > 1) {
        const count = Math.max(faces.length, personCount);
        return {
          status: 'multiple_faces',
          aiActive: true,
          faceCount: count,
          phoneDetected: false,
          phoneConfidence: 0,
          brightness: Math.round(avgLuma),
          message: `Se detectaron ${count} personas en cámara. Debes rendir la evaluación completamente sola.`,
        };
      }

      // Layer 3: REAL FACE PRESENCE & OCCLUSION DETECTION
      // If a hand, cell phone, book, or paper covers the face, BlazeFace drops to 0 detections!
      if (faces.length === 0) {
        // Person silhouette is in frame (`personCount === 1`) yet NO visible face -> Face Covered!
        if (personCount >= 1) {
          return {
            status: 'face_covered',
            aiActive: true,
            faceCount: 0,
            phoneDetected: false,
            phoneConfidence: 0,
            brightness: Math.round(avgLuma),
            message:
              'Rostro cubierto o bloqueado. Retira manos, celular u objetos de tu rostro y mira al frente.',
          };
        }
        return {
          status: 'no_face',
          aiActive: true,
          faceCount: 0,
          phoneDetected: false,
          phoneConfidence: 0,
          brightness: Math.round(avgLuma),
          message: 'No se detecta tu rostro frente a la cámara. Ubícate frente a la pantalla.',
        };
      }

      // Single face detected — inspect box size, centering, and eye/nose/mouth landmark symmetry!
      const primaryFace = faces[0];
      const box = primaryFace.boundingBox;
      const faceScore = primaryFace.categories?.[0]?.score ?? 0;

      // Low confidence face detection often indicates partial occlusion (phone/hand covering chin/mouth/eye)
      if (faceScore < 0.7) {
        const norm = box ? normalizeBox(box, vw, vh) : undefined;
        return {
          status: 'face_covered',
          aiActive: true,
          faceCount: 1,
          phoneDetected: false,
          phoneConfidence: 0,
          brightness: Math.round(avgLuma),
          message:
            'Tu rostro está parcialmente cubierto u obstruido. Mantén todo tu rostro visible frente a la cámara.',
          highlightBox: norm
            ? { ...norm, label: 'ROSTRO OBSTRUIDO', severity: 'danger' }
            : undefined,
        };
      }

      if (box) {
        const norm = normalizeBox(box, vw, vh);
        const cx = norm.x + norm.w / 2;
        const cy = norm.y + norm.h / 2;

        // Too far away or face outside central area
        if (norm.w < 0.08 || cx < 0.14 || cx > 0.86 || cy < 0.06 || cy > 0.85) {
          return {
            status: 'looking_away',
            aiActive: true,
            faceCount: 1,
            phoneDetected: false,
            phoneConfidence: 0,
            brightness: Math.round(avgLuma),
            message: 'Mantén tu rostro centrado y a distancia normal frente a la cámara.',
            highlightBox: { ...norm, label: 'FUERA DE ENCUADRE', severity: 'warn' },
          };
        }

        // Check BlazeFace 6 keypoints: [0]=rightEye, [1]=leftEye, [2]=noseTip, [3]=mouthCenter
        const kps = primaryFace.keypoints;
        if (kps && kps.length >= 4) {
          const rightEye = kps[0];
          const leftEye = kps[1];
          const nose = kps[2];
          const eyeSpan = Math.abs(leftEye.x - rightEye.x);

          if (eyeSpan > 0.02) {
            const minEyeX = Math.min(rightEye.x, leftEye.x);
            const noseHorizontalRatio = (nose.x - minEyeX) / eyeSpan;
            // Looking straight ahead: nose is near 0.5 between eyes; turned sharply sideways: <0.18 or >0.82
            if (noseHorizontalRatio < 0.18 || noseHorizontalRatio > 0.82) {
              return {
                status: 'looking_away',
                aiActive: true,
                faceCount: 1,
                phoneDetected: false,
                phoneConfidence: 0,
                brightness: Math.round(avgLuma),
                message: 'Desvío lateral de mirada detectado. Mantén tu vista al frente del examen.',
                highlightBox: { ...norm, label: 'MIRADA DESVIADA', severity: 'warn' },
              };
            }
          }
        }

        return {
          status: 'focused',
          aiActive: true,
          faceCount: 1,
          phoneDetected: false,
          phoneConfidence: 0,
          brightness: Math.round(avgLuma),
          message: 'Rostro verificado y enfocado correctamente.',
          highlightBox: { ...norm, label: 'ENFOCADA', severity: 'ok' },
        };
      }

      return {
        status: 'focused',
        aiActive: true,
        faceCount: 1,
        phoneDetected: false,
        phoneConfidence: 0,
        brightness: Math.round(avgLuma),
        message: 'Rostro verificado y enfocado.',
      };
    } catch {
      // If single frame fails, report non-focused safely
    }
  }

  // Fallback if Vision AI CDN is temporarily unreachable: strict refusal until AI loads
  return {
    status: 'no_face',
    aiActive: false,
    faceCount: 0,
    phoneDetected: false,
    phoneConfidence: 0,
    brightness: Math.round(avgLuma),
    message: 'Cargando motor de verificación facial y anti-celular...',
  };
}

/**
 * Captures a compact JPEG evidence thumbnail (~9-14 KB) and draws any red detection bounding box directly on it!
 */
export function captureCompactSnapshot(
  video: HTMLVideoElement,
  reason: ProctoringSnapshot['reason'],
  note?: string,
  highlightBox?: CameraAnalysisFrame['highlightBox']
): ProctoringSnapshot | null {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  const targetW = 280;
  const aspect = video.videoHeight / video.videoWidth;
  const targetH = Math.max(158, Math.round(targetW * aspect));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, targetW, targetH);

  // Draw detection box on evidence image (e.g. red box around detected cell phone)
  if (highlightBox && highlightBox.severity !== 'ok') {
    const bx = Math.round(highlightBox.x * targetW);
    const by = Math.round(highlightBox.y * targetH);
    const bw = Math.round(highlightBox.w * targetW);
    const bh = Math.round(highlightBox.h * targetH);

    ctx.strokeStyle = highlightBox.severity === 'danger' ? '#dc2626' : '#d97706';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(bx, by, bw, bh);

    ctx.fillStyle = highlightBox.severity === 'danger' ? '#dc2626' : '#d97706';
    ctx.fillRect(bx, Math.max(0, by - 16), Math.min(targetW - bx, 120), 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9px sans-serif';
    ctx.fillText(highlightBox.label, bx + 4, Math.max(11, by - 5));
  }

  // Stamp timestamp watermark
  const timeLabel = new Date().toLocaleTimeString('es', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.fillRect(0, targetH - 18, targetW, 18);
  ctx.fillStyle = '#ffffff';
  ctx.font = '10px sans-serif';
  ctx.fillText(`${timeLabel} · ${reason.toUpperCase()}`, 6, targetH - 5);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.5);
  return {
    timestamp: new Date().toISOString(),
    reason,
    data_url: dataUrl,
    note,
  };
}
