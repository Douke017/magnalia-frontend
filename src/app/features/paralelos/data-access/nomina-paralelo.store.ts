import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, exhaustMap, switchMap, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type {
  InscripcionFase1,
  ResultadoImportacion,
} from '../../../core/contracts/openapi.generated';
import { leerErrorHttp } from '../../../core/http/http-error.util';
import { ParalelosApiService } from './paralelos-api.service';

/** Límite binario de archivo acordado en el contrato 0.2.0 (2 MiB). */
export const NOMINA_MAX_BYTES = 2 * 1024 * 1024;

const TIPOS_MIME_NOMINA = new Set([
  'text/csv',
  'application/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export interface FilaRechazadaNomina {
  readonly fila: number;
  readonly codigo: string;
}

function validarArchivoNominaBasico(archivo: File): string | null {
  if (archivo.size === 0) {
    return 'El archivo seleccionado está vacío. Elige un CSV o XLSX válido.';
  }
  if (archivo.size > NOMINA_MAX_BYTES) {
    return 'El archivo supera el límite permitido de 2 MiB. Reduce su tamaño e intenta nuevamente.';
  }
  const nombre = archivo.name.trim().toLowerCase();
  const mime = archivo.type.trim().toLowerCase();
  const extensionValida = nombre.endsWith('.csv') || nombre.endsWith('.xlsx');
  if (!extensionValida && !TIPOS_MIME_NOMINA.has(mime)) {
    return 'Formato no admitido. Selecciona un archivo CSV (UTF-8) o XLSX de una hoja.';
  }
  return null;
}

function leerFilasRechazadas(
  cuerpo: Record<string, unknown> | null,
): readonly FilaRechazadaNomina[] {
  const crudas = cuerpo?.['filas'];
  if (!Array.isArray(crudas)) {
    return [];
  }
  const filas: FilaRechazadaNomina[] = [];
  for (const item of crudas) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const registro = item as Record<string, unknown>;
    if (
      typeof registro['fila'] === 'number' &&
      Number.isInteger(registro['fila']) &&
      registro['fila'] >= 1 &&
      typeof registro['codigo'] === 'string' &&
      registro['codigo'].trim()
    ) {
      filas.push({ fila: registro['fila'], codigo: registro['codigo'] });
    }
  }
  return filas;
}

export type NominaListaEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | {
      readonly tipo: 'cargado';
      readonly inscripciones: readonly InscripcionFase1[];
    };

export type ImportacionNominaEstado =
  | { readonly tipo: 'inactivo' }
  | { readonly tipo: 'subiendo'; readonly nombreArchivo: string }
  | {
      readonly tipo: 'exito';
      readonly resultado: ResultadoImportacion;
      readonly nombreArchivo: string;
    }
  | {
      readonly tipo: 'error-rechazado';
      readonly titulo: string;
      readonly mensaje: string;
      readonly filas: readonly FilaRechazadaNomina[];
      readonly accionArchivo: string;
    }
  | {
      readonly tipo: 'resultado-sin-confirmar';
      readonly mensaje: string;
      readonly nombreArchivo: string;
    };

@Injectable()
export class NominaParaleloStore {
  private readonly api = inject(ParalelosApiService);
  private readonly authStore = inject(AuthSessionStore);

  private readonly cargar$ = new Subject<{
    readonly paraleloId: string;
    readonly mantenerListaActual: boolean;
    readonly avisoALimpiar?: ImportacionNominaEstado;
  }>();
  private readonly importar$ = new Subject<{
    readonly paraleloId: string;
    readonly archivo: File;
  }>();

  private readonly _lista = signal<NominaListaEstado>({ tipo: 'cargando' });
  private readonly _importacion = signal<ImportacionNominaEstado>({
    tipo: 'inactivo',
  });
  private paraleloIdActual = '';

  readonly lista = this._lista.asReadonly();
  readonly importacion = this._importacion.asReadonly();
  readonly totalEstudiantes = computed(() => {
    const actual = this._lista();
    return actual.tipo === 'cargado' ? actual.inscripciones.length : 0;
  });

  constructor() {
    this.cargar$
      .pipe(
        switchMap(({ paraleloId, mantenerListaActual, avisoALimpiar }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          const idLimpio = paraleloId.trim();
          if (idLimpio !== this.paraleloIdActual) {
            this._importacion.set({ tipo: 'inactivo' });
          }
          this.paraleloIdActual = idLimpio;
          if (!idLimpio) {
            this._lista.set({ tipo: 'vacio' });
            return EMPTY;
          }

          if (!mantenerListaActual) {
            this._lista.set({ tipo: 'cargando' });
          }

          return this.api.listarNomina(idLimpio).pipe(
            tap((inscripciones) => {
              if (avisoALimpiar && this._importacion() === avisoALimpiar) {
                this._importacion.set({ tipo: 'inactivo' });
              }
              if (inscripciones.length === 0) {
                this._lista.set({ tipo: 'vacio' });
                return;
              }
              this._lista.set({ tipo: 'cargado', inscripciones });
            }),
            catchError((err: unknown) => {
              const errorHttp = leerErrorHttp(err);
              if (errorHttp.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }
              this._lista.set({
                tipo: 'error',
                mensaje:
                  errorHttp.message ??
                  'No se pudo cargar la nómina de estudiantes de este paralelo.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.importar$
      .pipe(
        exhaustMap(({ paraleloId, archivo }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }

          const errorBasico = validarArchivoNominaBasico(archivo);
          if (errorBasico) {
            this._importacion.set({
              tipo: 'error-rechazado',
              titulo: `No se envió ${archivo.name}`,
              mensaje: errorBasico,
              filas: [],
              accionArchivo: 'Seleccionar otro archivo',
            });
            return EMPTY;
          }

          this._importacion.set({
            tipo: 'subiendo',
            nombreArchivo: archivo.name,
          });

          return this.api.importarNomina(paraleloId, archivo).pipe(
            tap((resultado) => {
              if (paraleloId !== this.paraleloIdActual) {
                return;
              }
              this._importacion.set({
                tipo: 'exito',
                resultado,
                nombreArchivo: archivo.name,
              });
              this.cargar$.next({
                paraleloId,
                mantenerListaActual: true,
              });
            }),
            catchError((err: unknown) => {
              const errorHttp = leerErrorHttp(err);
              if (errorHttp.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }

              // Clasificar primero por estado HTTP: 0 o 5xx (con o sin JSON ErrorFase1) deja el resultado incierto.
              if (errorHttp.status === 0 || errorHttp.status >= 500) {
                this._importacion.set({
                  tipo: 'resultado-sin-confirmar',
                  mensaje:
                    'No se recibió confirmación definitiva del servidor tras el envío. La importación pudo haberse guardado; actualiza la nómina para verificar el estado actual.',
                  nombreArchivo: archivo.name,
                });
                return EMPTY;
              }

              if (errorHttp.status === 422) {
                this._importacion.set({
                  tipo: 'error-rechazado',
                  titulo: `La importación de ${archivo.name} fue rechazada`,
                  mensaje: `${errorHttp.message ?? 'El archivo contiene observaciones.'} La nómina anterior permanece sin cambios.`,
                  filas: leerFilasRechazadas(errorHttp.cuerpo),
                  accionArchivo: 'Seleccionar archivo corregido',
                });
                return EMPTY;
              }

              this._importacion.set({
                tipo: 'error-rechazado',
                titulo: `No se pudo importar ${archivo.name}`,
                mensaje:
                  errorHttp.message ??
                  'El servidor rechazó el archivo enviado. Verifica el formato e intenta nuevamente.',
                filas: [],
                accionArchivo: 'Seleccionar otro archivo',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  cargar(paraleloId: string): void {
    this.cargar$.next({
      paraleloId,
      mantenerListaActual: false,
    });
  }

  reintentarCarga(): void {
    const actual = this._importacion();
    this.cargar$.next({
      paraleloId: this.paraleloIdActual,
      mantenerListaActual: false,
      avisoALimpiar:
        actual.tipo === 'resultado-sin-confirmar' ? actual : undefined,
    });
  }

  importarArchivo(archivo: File): boolean {
    if (!this.paraleloIdActual || this._importacion().tipo === 'subiendo') {
      return false;
    }
    this.importar$.next({
      paraleloId: this.paraleloIdActual,
      archivo,
    });
    return true;
  }

  limpiarResultadoImportacion(): void {
    this._importacion.set({ tipo: 'inactivo' });
  }
}
