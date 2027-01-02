import type {
  CargaCuadernillo as BookletUpload,
  CuadernilloFase1 as Phase1Booklet,
  DetalleCuadernilloFase1 as Phase1BookletDetail,
  DetalleExamenFase1 as Phase1ExamDetail,
  EjercicioReferencia as ReferenceExercise,
  EstadoCuadernillo as BookletStatus,
  EstadoReferencia as ReferenceStatus,
  ExamenFase1 as Phase1Exam,
  IncidenciaProceso as ProcessingIssue,
  ObservacionFase1 as Phase1Observation,
  PaginaRecibida as ReceivedPage,
  PasoReferencia as ReferenceStep,
  PasoTranscrito as TranscribedStep,
  RegionPaso as StepRegion,
} from '../../../core/contracts/openapi.generated';

export type {
  Phase1Booklet,
  Phase1BookletDetail,
  Phase1ExamDetail,
  ReferenceExercise,
  BookletStatus,
  ReferenceStatus,
  Phase1Exam,
  ProcessingIssue,
  Phase1Observation,
  ReceivedPage,
  ReferenceStep,
  StepRegion,
  TranscribedStep,
};

export const EXAM_LIMITS = {
  MAX_EXAM_STATEMENT_BYTES: 16 * 1024 * 1024,
  MAX_STATEMENT_SCORE: 100,
  MAX_ALLOWED_SCORE: 1000,
  MAX_BOOKLET_PAGES: 10,
  MAX_BOOKLET_PHOTO_BYTES: 8 * 1024 * 1024,
  MAX_BOOKLET_BATCH_BYTES: 48 * 1024 * 1024,
} as const;

export type ProcessingIssueCode = ProcessingIssue['codigo'];
export type ResultCriterion = NonNullable<ReferenceExercise['criterioResultado']>;

export interface ExamStatementUploadPayload {
  readonly elementId: string;
  readonly title: string;
  readonly file: File;
  readonly maximumScore: number | null;
}

export interface BookletUploadPayload {
  readonly enrollmentId: BookletUpload['inscripcionId'];
  readonly pages: readonly File[];
  readonly completePages?: boolean;
}

export interface StatusDisplayMetadata {
  readonly label: string;
  readonly description: string;
  readonly tone: 'progress' | 'ok' | 'warning' | 'error';
  readonly active: boolean;
}

export const REFERENCE_STATUS_DISPLAY: Readonly<Record<ReferenceStatus, StatusDisplayMetadata>> = {
  EN_COLA: {
    label: 'En cola',
    description: 'El enunciado fue guardado y aguarda inicio de resolución.',
    tone: 'progress',
    active: true,
  },
  PROCESANDO: {
    label: 'Preparando solucionario',
    description: 'El servidor está generando el solucionario en LaTeX.',
    tone: 'progress',
    active: true,
  },
  LISTA: {
    label: 'Solucionario del enunciado listo',
    description: 'La solución estructurada está disponible para comparar resoluciones.',
    tone: 'ok',
    active: false,
  },
  REQUIERE_REVISION: {
    label: 'Requiere revisión',
    description: 'El solucionario está incompleto o es ambiguo y requiere revisión docente.',
    tone: 'warning',
    active: false,
  },
  FALLIDA: {
    label: 'Fallida',
    description: 'No se pudo completar el solucionario.',
    tone: 'error',
    active: false,
  },
};

export const BOOKLET_STATUS_DISPLAY: Readonly<Record<BookletStatus, StatusDisplayMetadata>> = {
  EN_COLA: {
    label: 'Recibido en cola',
    description: 'Las copias protegidas están en cola para la transcripción.',
    tone: 'progress',
    active: true,
  },
  TRANSCRIBIENDO: {
    label: 'Transcribiendo',
    description: 'El procesador está leyendo los pasos manuscritos por página.',
    tone: 'progress',
    active: true,
  },
  ESPERA_REFERENCIA: {
    label: 'Esperando solucionario',
    description:
      'La transcripción terminó y aguarda a que el solucionario del enunciado esté listo.',
    tone: 'warning',
    active: true,
  },
  ESPERA_RUBRICA: {
    label: 'Esperando rúbrica',
    description: 'Confirma la rúbrica de la asignatura para calificar.',
    tone: 'warning',
    active: true,
  },
  COMPARANDO: {
    label: 'Comparando',
    description: 'Se contrasta el manuscrito contra el solucionario.',
    tone: 'progress',
    active: true,
  },
  GENERANDO_PDF: {
    label: 'Generando informe PDF',
    description: 'El servidor está compilando el informe de revisión docente.',
    tone: 'progress',
    active: true,
  },
  LISTO: {
    label: 'Listo',
    description: 'El procesamiento finalizó y el informe está disponible.',
    tone: 'ok',
    active: false,
  },
  REQUIERE_REVISION: {
    label: 'Requiere revisión',
    description: 'La resolución quedó detenida con observaciones que requieren atención.',
    tone: 'warning',
    active: false,
  },
  FALLIDO: {
    label: 'Fallido',
    description: 'El procesamiento se detuvo.',
    tone: 'error',
    active: false,
  },
};

export function generateIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function formatBinarySize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${bytes} B`;
}

const pointsFormat = new Intl.NumberFormat('es-BO', {
  maximumSignificantDigits: 17,
  useGrouping: false,
});

export function formatPoints(points: number): string {
  return pointsFormat.format(points);
}

// The subtotal's maximum covers scored items only. Use the scale saved with
// this comparison, even when a newer version of the exam has a different one.
export function formatProvisionalScore(
  result: Phase1BookletDetail['valoracionPorResultado'],
): string | null {
  if (!result) return null;
  const { subtotal, puntajeMaximo, items } = result;
  const allPending = items.length > 0 && items.every(
    (item) => item.estado === 'PENDIENTE' && item.puntajeMaximo !== null && item.puntos === null,
  );
  const points = subtotal?.puntos ?? (allPending ? 0 : null);
  if (points === null) return null;
  if (puntajeMaximo === null || points > puntajeMaximo) return formatPoints(points) + ' puntos';
  return formatPoints(points) + '/' + formatPoints(puntajeMaximo) + ' puntos';
}

export interface FriendlyIssueDisplay {
  readonly title: string;
  readonly message: string;
  readonly tone: 'warning' | 'error';
}

export function formatProcessingIssue(issue: ProcessingIssue): FriendlyIssueDisplay {
  switch (issue.codigo) {
    case 'LECTURA_DUDOSA':
      return {
        title: 'Revisión visual recomendada',
        message:
          'Algunos trazos del manuscrito no se leyeron con total certeza. Revisa los ejercicios señalados en las páginas originales antes de dar por definitiva la calificación.',
        tone: 'warning',
      };
    case 'REFERENCIA_INCOMPLETA':
      return {
        title: 'Solucionario incompleto',
        message: issue.mensaje,
        tone: 'warning',
      };
    case 'COMPILACION_FALLIDA':
      return {
        title: 'No se pudo generar el informe PDF',
        message: issue.reintentable
          ? 'La transcripción y el análisis se conservan. Puedes volver a generar el PDF.'
          : 'La transcripción y el análisis se conservan. Se agotaron los intentos de generar el PDF.',
        tone: 'error',
      };
    case 'SEMESTRE_NO_VIGENTE':
      return {
        title: 'El paralelo pertenece a otro semestre',
        message: 'Comprueba el semestre vigente antes de continuar. Puedes consultar los trabajos guardados.',
        tone: 'warning',
      };
    case 'PROVEEDOR_NO_DISPONIBLE':
      return {
        title: 'El servicio del modelo no completó la solicitud',
        message: issue.reintentable
          ? 'Puedes reintentar en unos momentos.'
          : 'Se agotaron los intentos disponibles.',
        tone: 'error',
      };
    case 'ERROR_INTERNO':
      return {
        title: 'Error interno de procesamiento',
        message: 'Revisa el estado del trabajo. Si el problema persiste, comunícalo al responsable del sistema.',
        tone: 'error',
      };
    case 'DEPENDENCIA_TEMPORAL':
      return {
        title: 'Procesamiento interrumpido',
        message: issue.reintentable
          ? 'Revisa el estado del trabajo antes de reintentar.'
          : 'El trabajo no dispone de más intentos.',
        tone: 'warning',
      };
    default:
      return {
        title: 'Aviso de procesamiento',
        message: issue.mensaje,
        tone: 'warning',
      };
  }
}
