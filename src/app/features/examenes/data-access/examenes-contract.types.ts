import type {
  CargaCuadernillo,
  CuadernilloFase1,
  DetalleCuadernilloFase1,
  DetalleExamenFase1,
  EjercicioReferencia,
  EstadoCuadernillo,
  EstadoReferencia,
  ExamenFase1,
  IncidenciaProceso,
  ObservacionFase1,
  PaginaRecibida,
  PasoReferencia,
  PasoTranscrito,
} from '../../../core/contracts/openapi.generated';

export type {
  CargaCuadernillo,
  CuadernilloFase1,
  DetalleCuadernilloFase1,
  DetalleExamenFase1,
  EjercicioReferencia,
  EstadoCuadernillo,
  EstadoReferencia,
  ExamenFase1,
  IncidenciaProceso,
  ObservacionFase1,
  PaginaRecibida,
  PasoReferencia,
  PasoTranscrito,
};

export const LIMITES_EXAMENES = {
  ENUNCIADO_MAX_BYTES: 16 * 1024 * 1024,
  PUNTAJE_MAXIMO_LIMITE: 1000,
  CUADERNILLO_MAX_PAGINAS: 10,
  CUADERNILLO_MAX_FOTO_BYTES: 8 * 1024 * 1024,
  CUADERNILLO_MAX_LOTE_BYTES: 48 * 1024 * 1024,
} as const;

export type CodigoIncidenciaProceso = IncidenciaProceso['codigo'];

export interface CargaEnunciadoPayload {
  readonly elementoId: string;
  readonly titulo: string;
  readonly archivo: File;
  readonly puntajeMaximo: number | null;
}

export type CargaCuadernilloPayload = Omit<CargaCuadernillo, 'paginas'> & {
  readonly paginas: readonly File[];
};

export interface MetadatoEstadoVisual {
  readonly etiqueta: string;
  readonly descripcion: string;
  readonly tono: 'progreso' | 'ok' | 'aviso' | 'error';
  readonly activo: boolean;
}

export const ESTADOS_REFERENCIA_VISUAL: Readonly<
  Record<EstadoReferencia, MetadatoEstadoVisual>
> = {
  EN_COLA: {
    etiqueta: 'En cola',
    descripcion: 'El enunciado fue guardado y aguarda inicio de resolución.',
    tono: 'progreso',
    activo: true,
  },
  PROCESANDO: {
    etiqueta: 'Procesando referencia',
    descripcion: 'El servidor está generando la solución de referencia en LaTeX.',
    tono: 'progreso',
    activo: true,
  },
  LISTA: {
    etiqueta: 'Referencia lista',
    descripcion: 'La solución estructurada está disponible para comparar cuadernillos.',
    tono: 'ok',
    activo: false,
  },
  REQUIERE_REVISION: {
    etiqueta: 'Requiere revisión',
    descripcion: 'La referencia resultó incompleta o ambigua y requiere revisión docente.',
    tono: 'aviso',
    activo: false,
  },
  FALLIDA: {
    etiqueta: 'Fallida',
    descripcion: 'No se pudo completar la solución de referencia.',
    tono: 'error',
    activo: false,
  },
};

export const ESTADOS_CUADERNILLO_VISUAL: Readonly<
  Record<EstadoCuadernillo, MetadatoEstadoVisual>
> = {
  EN_COLA: {
    etiqueta: 'Recibido en cola',
    descripcion: 'Las páginas originales fueron guardadas y esperan lectura.',
    tono: 'progreso',
    activo: true,
  },
  TRANSCRIBIENDO: {
    etiqueta: 'Transcribiendo',
    descripcion: 'El procesador está leyendo los pasos manuscritos por página.',
    tono: 'progreso',
    activo: true,
  },
  ESPERA_REFERENCIA: {
    etiqueta: 'Esperando referencia',
    descripcion:
      'La transcripción terminó y aguarda a que la solución de referencia del examen esté lista.',
    tono: 'aviso',
    activo: true,
  },
  COMPARANDO: {
    etiqueta: 'Comparando',
    descripcion: 'Se contrasta el manuscrito contra la solución de referencia.',
    tono: 'progreso',
    activo: true,
  },
  GENERANDO_PDF: {
    etiqueta: 'Generando informe PDF',
    descripcion: 'El servidor está compilando el informe de revisión docente.',
    tono: 'progreso',
    activo: true,
  },
  LISTO: {
    etiqueta: 'Listo',
    descripcion: 'El procesamiento finalizó y el informe está disponible.',
    tono: 'ok',
    activo: false,
  },
  REQUIERE_REVISION: {
    etiqueta: 'Requiere revisión',
    descripcion: 'El cuadernillo quedó detenido con observaciones que requieren atención.',
    tono: 'aviso',
    activo: false,
  },
  FALLIDO: {
    etiqueta: 'Fallido',
    descripcion: 'Ocurrió un fallo durante el procesamiento remoto.',
    tono: 'error',
    activo: false,
  },
};

export function generarIdempotencyKey(): string {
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

export function formatearTamanoBinario(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${bytes} B`;
}
