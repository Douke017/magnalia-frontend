import type { BookletStatus, ReferenceStatus } from '../../data-access/exams-contract.types';

export interface LocalProgress {
  readonly total: number;
  readonly ready: number;
  readonly failed: number;
  readonly busy: boolean;
}

const solutionSteps = ['Preparando solución', 'Transcribiendo', 'Resolviendo'];
const examSteps = ['Preparando examen', 'Procesando', 'Transcribiendo', 'Calificando'];

export interface Progress {
  readonly steps: readonly string[];
  readonly step: number;
  readonly percent: number;
  readonly hint: string;
  readonly estimated: boolean;
}

// A timer can fill part of the current stage. Only the server can finish a job.
function fraction(elapsed: number, duration: number): number {
  return Math.min(0.94, Math.max(0, elapsed / duration));
}

export function referenceProgress(
  status: ReferenceStatus | 'UPLOADING',
  elapsed: number,
): Progress | null {
  const steps = solutionSteps;
  switch (status) {
    case 'UPLOADING':
    case 'EN_COLA':
      return {
        steps,
        step: 0,
        percent: status === 'UPLOADING' ? 6 : 15,
        hint: status === 'UPLOADING' ? 'Enviando enunciado' : 'En cola',
        estimated: false,
      };
    case 'PROCESANDO': {
      // Reading and solving share a single provider request. The observed duration is about 40 s.
      const solving = elapsed >= 14;
      return {
        steps,
        step: solving ? 2 : 1,
        percent: Math.round(20 + 80 * fraction(elapsed, 40)),
        hint: 'Avance estimado',
        estimated: true,
      };
    }
    case 'LISTA':
      return { steps, step: steps.length, percent: 100, hint: 'Solución lista', estimated: false };
    default:
      return null;
  }
}

export function bookletProgress(
  status: BookletStatus | 'LOCAL' | 'UPLOADING',
  elapsed: number,
  local?: LocalProgress,
): Progress | null {
  const steps = examSteps;
  const frame = (step: number, percent: number, hint: string, estimated = false): Progress => ({
    steps,
    step,
    percent: Math.round(percent),
    hint,
    estimated,
  });
  switch (status) {
    case 'LOCAL':
      if (!local?.total) return null;
      return frame(
        0,
        (25 * local.ready) / local.total,
        local.failed
          ? 'Revisa las hojas pendientes'
          : local.busy
            ? 'Preparando en este dispositivo'
            : 'Confirma las hojas para continuar',
      );
    case 'UPLOADING':
      return frame(1, 25, 'Enviando copias protegidas');
    case 'EN_COLA':
      return frame(1, 30, 'Recibido en cola');
    case 'TRANSCRIBIENDO':
      return frame(2, 50 + 25 * fraction(elapsed, 100), 'Avance estimado', true);
    case 'ESPERA_REFERENCIA':
      return frame(2, 75, 'En espera de la solución de referencia');
    case 'ESPERA_RUBRICA':
      return frame(2, 75, 'En espera de la rúbrica');
    case 'COMPARANDO':
      return frame(3, 75 + 20 * fraction(elapsed, 50), 'Avance estimado', true);
    case 'GENERANDO_PDF':
      return frame(3, 95 + 4 * fraction(elapsed, 10), 'Generando informe', true);
    case 'LISTO':
      return frame(steps.length, 100, 'Procesamiento terminado');
    default:
      return null;
  }
}
