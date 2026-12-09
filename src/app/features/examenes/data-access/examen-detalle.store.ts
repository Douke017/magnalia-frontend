import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  from,
  fromEvent,
  merge,
  switchMap,
  tap,
  timer,
} from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type {
  ElementoFase1,
  InscripcionFase1,
} from '../../../core/contracts/openapi.generated';
import {
  leerErrorHttp,
  leerErrorHttpAsync,
} from '../../../core/http/http-error.util';
import { ParalelosApiService } from '../../paralelos/data-access/paralelos-api.service';
import { ExamenesApiService } from './examenes-api.service';
import {
  type CargaCuadernilloPayload,
  type CuadernilloFase1,
  type DetalleExamenFase1,
  ESTADOS_CUADERNILLO_VISUAL,
  ESTADOS_REFERENCIA_VISUAL,
  generarIdempotencyKey,
} from './examenes-contract.types';
import { POLLING_INTERVAL_MS } from './polling-interval.token';

export type ExamenDetalleEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'invalido' }
  | { readonly tipo: 'no-encontrado' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'cargado'; readonly examen: DetalleExamenFase1 };

export type EnunciadoPreviewEstado =
  | { readonly tipo: 'inactivo' }
  | { readonly tipo: 'cargando' }
  | {
      readonly tipo: 'listo';
      readonly url: string;
      readonly mime: string;
      readonly esPdf: boolean;
    }
  | { readonly tipo: 'error'; readonly mensaje: string };

export type NominaCapturaEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | {
      readonly tipo: 'cargado';
      readonly inscripciones: readonly InscripcionFase1[];
    };

export type CuadernillosListaEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | {
      readonly tipo: 'cargado';
      readonly cuadernillos: readonly CuadernilloFase1[];
    };

export type EnvioCuadernilloEstado =
  | { readonly tipo: 'inactivo' }
  | { readonly tipo: 'enviando' }
  | {
      readonly tipo: 'recibido';
      readonly cuadernilloId: string;
      readonly version: number;
    }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'sin-confirmar'; readonly mensaje: string };

export type ReintentoReferenciaEstado =
  | { readonly tipo: 'inactivo' }
  | { readonly tipo: 'enviando' }
  | { readonly tipo: 'error'; readonly mensaje: string };

interface ContextoExamen {
  readonly paraleloId: string;
  readonly examenId: string;
}

function huellaCuadernillo(payload: CargaCuadernilloPayload): string {
  const paginas = payload.paginas
    .map((f, idx) => `${idx}:${f.name}:${f.size}:${f.lastModified}`)
    .join(';');
  return `${payload.inscripcionId}|${paginas}`;
}

@Injectable()
export class ExamenDetalleStore {
  private readonly examenesApi = inject(ExamenesApiService);
  private readonly paralelosApi = inject(ParalelosApiService);
  private readonly authStore = inject(AuthSessionStore);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pollingIntervalMs = inject(POLLING_INTERVAL_MS);

  private readonly cargarExamen$ = new Subject<{
    readonly contexto: ContextoExamen;
    readonly silencioso: boolean;
    readonly manual?: boolean;
  }>();
  private readonly cargarElementos$ = new Subject<string>();
  private readonly cargarNomina$ = new Subject<string>();
  private readonly cargarCuadernillos$ = new Subject<{
    readonly contexto: ContextoExamen;
    readonly silencioso: boolean;
    readonly manual?: boolean;
    readonly avisoALimpiar?: EnvioCuadernilloEstado;
  }>();
  private readonly cargarEnunciado$ = new Subject<ContextoExamen>();
  private readonly reintentarRef$ = new Subject<ContextoExamen>();
  private readonly enviarCuadernillo$ = new Subject<{
    readonly contexto: ContextoExamen;
    readonly payload: CargaCuadernilloPayload;
    readonly idempotencyKey: string;
  }>();

  private readonly _examen = signal<ExamenDetalleEstado>({ tipo: 'cargando' });
  private readonly _elementos = signal<readonly ElementoFase1[]>([]);
  private readonly _enunciado = signal<EnunciadoPreviewEstado>({
    tipo: 'inactivo',
  });
  private readonly _nomina = signal<NominaCapturaEstado>({ tipo: 'cargando' });
  private readonly _cuadernillos = signal<CuadernillosListaEstado>({
    tipo: 'cargando',
  });
  private readonly _envioCuadernillo = signal<EnvioCuadernilloEstado>({
    tipo: 'inactivo',
  });
  private readonly _reintentoRef = signal<ReintentoReferenciaEstado>({
    tipo: 'inactivo',
  });
  private readonly _actualizandoExamen = signal(false);
  private readonly _errorActualizacionExamen = signal<string | null>(null);
  private readonly _actualizandoCuadernillos = signal(false);
  private readonly _errorActualizacionCuadernillos = signal<string | null>(null);

  private contextoActual: ContextoExamen | null = null;
  private intentoCuadernillo: { huella: string; clave: string } | null = null;
  private urlEnunciadoActiva: string | null = null;

  readonly examen = this._examen.asReadonly();
  readonly enunciado = this._enunciado.asReadonly();
  readonly nomina = this._nomina.asReadonly();
  readonly cuadernillos = this._cuadernillos.asReadonly();
  readonly envioCuadernillo = this._envioCuadernillo.asReadonly();
  readonly reintentoReferencia = this._reintentoRef.asReadonly();
  readonly actualizandoExamen = this._actualizandoExamen.asReadonly();
  readonly errorActualizacionExamen =
    this._errorActualizacionExamen.asReadonly();
  readonly actualizandoCuadernillos =
    this._actualizandoCuadernillos.asReadonly();
  readonly errorActualizacionCuadernillos =
    this._errorActualizacionCuadernillos.asReadonly();

  readonly nombreElemento = computed(() => {
    const estado = this._examen();
    if (estado.tipo !== 'cargado') {
      return '';
    }
    const encontrado = this._elementos().find(
      (item) => item.id === estado.examen.elementoId,
    );
    return encontrado?.nombre ?? '';
  });

  readonly inscripcionesPorId = computed<
    ReadonlyMap<string, InscripcionFase1>
  >(() => {
    const estado = this._nomina();
    if (estado.tipo !== 'cargado') {
      return new Map();
    }
    return new Map(estado.inscripciones.map((item) => [item.id, item]));
  });

  readonly puedeReintentarReferencia = computed(() => {
    const estado = this._examen();
    if (estado.tipo !== 'cargado') {
      return false;
    }
    const { estadoReferencia, incidencia } = estado.examen;
    return (
      (estadoReferencia === 'FALLIDA' ||
        estadoReferencia === 'REQUIERE_REVISION') &&
      incidencia[0]?.reintentable === true
    );
  });

  readonly referenciaActiva = computed(() => {
    const estado = this._examen();
    if (estado.tipo !== 'cargado') {
      return false;
    }
    return ESTADOS_REFERENCIA_VISUAL[estado.examen.estadoReferencia].activo;
  });

  readonly hayCuadernillosActivos = computed(() => {
    const estado = this._cuadernillos();
    if (estado.tipo !== 'cargado') {
      return false;
    }
    return estado.cuadernillos.some(
      (item) => ESTADOS_CUADERNILLO_VISUAL[item.estado].activo,
    );
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.revocarUrlEnunciado();
    });

    this.cargarExamen$
      .pipe(
        switchMap(({ contexto, silencioso, manual }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          const mismoExamenCargado =
            this._examen().tipo === 'cargado' &&
            (this._examen() as { readonly tipo: 'cargado'; readonly examen: DetalleExamenFase1 })
              .examen.id === contexto.examenId;

          if (manual) {
            this._actualizandoExamen.set(true);
            this._errorActualizacionExamen.set(null);
          } else if (!silencioso && !mismoExamenCargado) {
            this._examen.set({ tipo: 'cargando' });
            this._errorActualizacionExamen.set(null);
          }

          return this.examenesApi
            .obtenerExamen(contexto.paraleloId, contexto.examenId)
            .pipe(
              tap((detalle) => {
                const eraInicial = !silencioso && !mismoExamenCargado;
                this._actualizandoExamen.set(false);
                this._errorActualizacionExamen.set(null);
                this._examen.set({ tipo: 'cargado', examen: detalle });
                if (eraInicial) {
                  this.cargarElementos$.next(contexto.paraleloId);
                  this.cargarNomina$.next(contexto.paraleloId);
                  this.cargarCuadernillos$.next({ contexto, silencioso: false });
                }
              }),
              catchError((err: unknown) => {
                this._actualizandoExamen.set(false);
                const errorHttp = leerErrorHttp(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirigirPorNoAutorizado();
                  return EMPTY;
                }
                if (mismoExamenCargado) {
                  if (manual) {
                    this._errorActualizacionExamen.set(
                      errorHttp.message ??
                        'No se pudo actualizar el estado del examen. Intenta nuevamente.',
                    );
                  }
                  return EMPTY;
                }
                if (errorHttp.status === 400) {
                  this._examen.set({ tipo: 'invalido' });
                  return EMPTY;
                }
                if (errorHttp.status === 404) {
                  this._examen.set({ tipo: 'no-encontrado' });
                  return EMPTY;
                }
                this._examen.set({
                  tipo: 'error',
                  mensaje:
                    errorHttp.message ??
                    'No se pudo cargar el detalle del examen.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.cargarElementos$
      .pipe(
        switchMap((paraleloId) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          return this.paralelosApi.listarElementos(paraleloId).pipe(
            tap((lista) => this._elementos.set(lista)),
            catchError((err: unknown) => {
              if (leerErrorHttp(err).status === 401) {
                this.authStore.redirigirPorNoAutorizado();
              }
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.cargarNomina$
      .pipe(
        switchMap((paraleloId) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._nomina.set({ tipo: 'cargando' });
          return this.paralelosApi.listarNomina(paraleloId).pipe(
            tap((inscripciones) => {
              if (inscripciones.length === 0) {
                this._nomina.set({ tipo: 'vacio' });
                return;
              }
              this._nomina.set({ tipo: 'cargado', inscripciones });
            }),
            catchError((err: unknown) => {
              const errorHttp = leerErrorHttp(err);
              if (errorHttp.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }
              this._nomina.set({
                tipo: 'error',
                mensaje:
                  errorHttp.message ??
                  'No se pudo cargar la nómina de estudiantes.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.cargarCuadernillos$
      .pipe(
        switchMap(({ contexto, silencioso, manual, avisoALimpiar }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          const yaCargado = this._cuadernillos().tipo === 'cargado';
          if (manual) {
            this._actualizandoCuadernillos.set(true);
            this._errorActualizacionCuadernillos.set(null);
          } else if (!silencioso && !yaCargado) {
            this._cuadernillos.set({ tipo: 'cargando' });
            this._errorActualizacionCuadernillos.set(null);
          }
          return this.examenesApi
            .listarCuadernillos(contexto.paraleloId, contexto.examenId)
            .pipe(
              tap((cuadernillos) => {
                this._actualizandoCuadernillos.set(false);
                this._errorActualizacionCuadernillos.set(null);
                if (
                  avisoALimpiar &&
                  this._envioCuadernillo() === avisoALimpiar
                ) {
                  this._envioCuadernillo.set({ tipo: 'inactivo' });
                }
                if (cuadernillos.length === 0) {
                  this._cuadernillos.set({ tipo: 'vacio' });
                  return;
                }
                this._cuadernillos.set({ tipo: 'cargado', cuadernillos });
              }),
              catchError((err: unknown) => {
                this._actualizandoCuadernillos.set(false);
                const errorHttp = leerErrorHttp(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirigirPorNoAutorizado();
                  return EMPTY;
                }
                if (yaCargado) {
                  if (manual) {
                    this._errorActualizacionCuadernillos.set(
                      errorHttp.message ??
                        'No se pudo actualizar la lista de cuadernillos. Intenta nuevamente.',
                    );
                  }
                  return EMPTY;
                }
                this._cuadernillos.set({
                  tipo: 'error',
                  mensaje:
                    errorHttp.message ??
                    'No se pudieron consultar los cuadernillos recibidos.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.cargarEnunciado$
      .pipe(
        switchMap((contexto) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._enunciado.set({ tipo: 'cargando' });
          return this.examenesApi
            .obtenerEnunciado(contexto.paraleloId, contexto.examenId)
            .pipe(
              tap((blob) => {
                this.revocarUrlEnunciado();
                const url = URL.createObjectURL(blob);
                this.urlEnunciadoActiva = url;
                const mime = blob.type || 'application/octet-stream';
                this._enunciado.set({
                  tipo: 'listo',
                  url,
                  mime,
                  esPdf: mime === 'application/pdf',
                });
              }),
              catchError((err: unknown) =>
                from(leerErrorHttpAsync(err)).pipe(
                  switchMap((errorHttp) => {
                    if (errorHttp.status === 401) {
                      this.authStore.redirigirPorNoAutorizado();
                      return EMPTY;
                    }
                    if (
                      !this.contextoActual ||
                      this.contextoActual.examenId !== contexto.examenId
                    ) {
                      return EMPTY;
                    }
                    this._enunciado.set({
                      tipo: 'error',
                      mensaje:
                        errorHttp.message ??
                        'No se pudo abrir el enunciado original en este momento.',
                    });
                    return EMPTY;
                  }),
                ),
              ),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.reintentarRef$
      .pipe(
        exhaustMap((contexto) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._reintentoRef.set({ tipo: 'enviando' });
          return this.examenesApi
            .reintentarReferencia(contexto.paraleloId, contexto.examenId)
            .pipe(
              tap((actualizado) => {
                const estadoActual = this._examen();
                if (
                  estadoActual.tipo === 'cargado' &&
                  estadoActual.examen.id === actualizado.id
                ) {
                  this._examen.set({
                    tipo: 'cargado',
                    examen: {
                      ...estadoActual.examen,
                      estadoReferencia: actualizado.estadoReferencia,
                      actualizadoEn: actualizado.actualizadoEn,
                      incidencia: [],
                    },
                  });
                }
                this._reintentoRef.set({ tipo: 'inactivo' });
                this.cargarExamen$.next({ contexto, silencioso: true });
              }),
              catchError((err: unknown) => {
                const errorHttp = leerErrorHttp(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirigirPorNoAutorizado();
                  return EMPTY;
                }
                if (
                  errorHttp.status === 409 &&
                  errorHttp.codigo === 'REINTENTO_NO_DISPONIBLE'
                ) {
                  this._reintentoRef.set({ tipo: 'inactivo' });
                  this.cargarExamen$.next({ contexto, silencioso: true });
                  return EMPTY;
                }
                this._reintentoRef.set({
                  tipo: 'error',
                  mensaje:
                    errorHttp.message ??
                    'No se pudo solicitar el reintento de la referencia.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.enviarCuadernillo$
      .pipe(
        exhaustMap(({ contexto, payload, idempotencyKey }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._envioCuadernillo.set({ tipo: 'enviando' });
          return this.examenesApi
            .recibirCuadernillo(
              contexto.paraleloId,
              contexto.examenId,
              payload,
              idempotencyKey,
            )
            .pipe(
              tap((cuadernillo) => {
                if (
                  !this.contextoActual ||
                  this.contextoActual.examenId !== contexto.examenId
                ) {
                  return;
                }
                this.intentoCuadernillo = null;
                this._envioCuadernillo.set({
                  tipo: 'recibido',
                  cuadernilloId: cuadernillo.id,
                  version: cuadernillo.version,
                });
                void this.router.navigate([
                  '/paralelos',
                  contexto.paraleloId,
                  'examenes',
                  contexto.examenId,
                  'cuadernillos',
                  cuadernillo.id,
                ]);
              }),
              catchError((err: unknown) => {
                const errorHttp = leerErrorHttp(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirigirPorNoAutorizado();
                  return EMPTY;
                }
                if (errorHttp.status === 0 || errorHttp.status >= 500) {
                  this._envioCuadernillo.set({
                    tipo: 'sin-confirmar',
                    mensaje:
                      'Se perdió la conexión antes de confirmar la recepción. Conservamos tus fotos y su orden: puedes reintentar con la misma clave o consultar la lista para verificar si ya fue recibido.',
                  });
                  return EMPTY;
                }
                if (
                  errorHttp.status === 409 &&
                  errorHttp.codigo === 'CLAVE_REUTILIZADA'
                ) {
                  this.intentoCuadernillo = null;
                  this._envioCuadernillo.set({
                    tipo: 'error',
                    mensaje:
                      errorHttp.message ??
                      'La clave de envío ya fue usada con otro contenido. Actualizamos la lista para que verifiques los cuadernillos recibidos.',
                  });
                  this.cargarCuadernillos$.next({ contexto, silencioso: false });
                  return EMPTY;
                }
                this.intentoCuadernillo = null;
                this._envioCuadernillo.set({
                  tipo: 'error',
                  mensaje:
                    errorHttp.message ??
                    'El servidor rechazó la carga del cuadernillo. Revisa las páginas e intenta nuevamente.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    const pulsos$ =
      typeof window !== 'undefined'
        ? merge(
            timer(this.pollingIntervalMs, this.pollingIntervalMs),
            fromEvent(window, 'focus'),
          )
        : timer(this.pollingIntervalMs, this.pollingIntervalMs);

    pulsos$.pipe(takeUntilDestroyed()).subscribe(() => {
      if (!this.contextoActual || this.authStore.ocultarContenidoAcademico()) {
        return;
      }
      if (this.referenciaActiva() && !this._actualizandoExamen()) {
        this.cargarExamen$.next({
          contexto: this.contextoActual,
          silencioso: true,
        });
      }
      if (
        this.hayCuadernillosActivos() &&
        !this._actualizandoCuadernillos()
      ) {
        this.cargarCuadernillos$.next({
          contexto: this.contextoActual,
          silencioso: true,
        });
      }
    });
  }

  cargar(paraleloId: string, examenId: string): void {
    const pId = paraleloId.trim();
    const eId = examenId.trim();
    const cambio =
      !this.contextoActual ||
      this.contextoActual.paraleloId !== pId ||
      this.contextoActual.examenId !== eId;

    if (cambio) {
      this.revocarUrlEnunciado();
      this._enunciado.set({ tipo: 'inactivo' });
      this._envioCuadernillo.set({ tipo: 'inactivo' });
      this._reintentoRef.set({ tipo: 'inactivo' });
      this._actualizandoExamen.set(false);
      this._errorActualizacionExamen.set(null);
      this._actualizandoCuadernillos.set(false);
      this._errorActualizacionCuadernillos.set(null);
      this.intentoCuadernillo = null;
    }

    if (!pId || !eId) {
      this.contextoActual = null;
      this._examen.set({ tipo: 'invalido' });
      return;
    }

    const contexto: ContextoExamen = { paraleloId: pId, examenId: eId };
    this.contextoActual = contexto;
    this.cargarExamen$.next({ contexto, silencioso: false });
  }

  reintentarExamen(): void {
    if (!this.contextoActual) {
      return;
    }
    const yaCargado = this._examen().tipo === 'cargado';
    this.cargarExamen$.next({
      contexto: this.contextoActual,
      silencioso: yaCargado,
      manual: yaCargado,
    });
  }

  reintentarNomina(): void {
    if (this.contextoActual) {
      this.cargarNomina$.next(this.contextoActual.paraleloId);
    }
  }

  reintentarCuadernillos(): void {
    if (!this.contextoActual) {
      return;
    }
    const actual = this._envioCuadernillo();
    const yaCargado = this._cuadernillos().tipo === 'cargado';
    this.cargarCuadernillos$.next({
      contexto: this.contextoActual,
      silencioso: yaCargado,
      manual: yaCargado,
      avisoALimpiar: actual.tipo === 'sin-confirmar' ? actual : undefined,
    });
  }

  abrirEnunciado(): void {
    if (this.contextoActual) {
      this.cargarEnunciado$.next(this.contextoActual);
    }
  }

  cerrarEnunciado(): void {
    this.revocarUrlEnunciado();
    this._enunciado.set({ tipo: 'inactivo' });
  }

  solicitarReintentoReferencia(): void {
    if (this.contextoActual && this.puedeReintentarReferencia()) {
      this.reintentarRef$.next(this.contextoActual);
    }
  }

  enviarCuadernillo(payload: CargaCuadernilloPayload): boolean {
    if (
      !this.contextoActual ||
      this._envioCuadernillo().tipo === 'enviando'
    ) {
      return false;
    }
    const huella = huellaCuadernillo(payload);
    if (!this.intentoCuadernillo || this.intentoCuadernillo.huella !== huella) {
      this.intentoCuadernillo = { huella, clave: generarIdempotencyKey() };
    }
    this.enviarCuadernillo$.next({
      contexto: this.contextoActual,
      payload,
      idempotencyKey: this.intentoCuadernillo.clave,
    });
    return true;
  }

  invalidarIntentoCuadernillo(): void {
    this.intentoCuadernillo = null;
    if (
      this._envioCuadernillo().tipo === 'error' ||
      this._envioCuadernillo().tipo === 'sin-confirmar'
    ) {
      this._envioCuadernillo.set({ tipo: 'inactivo' });
    }
  }

  private revocarUrlEnunciado(): void {
    if (this.urlEnunciadoActiva) {
      URL.revokeObjectURL(this.urlEnunciadoActiva);
      this.urlEnunciadoActiva = null;
    }
  }
}
