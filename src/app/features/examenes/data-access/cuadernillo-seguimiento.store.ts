import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  from,
  fromEvent,
  merge,
  mergeMap,
  switchMap,
  tap,
  timer,
} from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { InscripcionFase1 } from '../../../core/contracts/openapi.generated';
import {
  leerErrorHttp,
  leerErrorHttpAsync,
} from '../../../core/http/http-error.util';
import { ParalelosApiService } from '../../paralelos/data-access/paralelos-api.service';
import { ExamenesApiService } from './examenes-api.service';
import {
  type DetalleCuadernilloFase1,
  type DetalleExamenFase1,
  ESTADOS_CUADERNILLO_VISUAL,
} from './examenes-contract.types';
import { POLLING_INTERVAL_MS } from './polling-interval.token';

export type CuadernilloDetalleEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'invalido' }
  | { readonly tipo: 'no-encontrado' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | {
      readonly tipo: 'cargado';
      readonly cuadernillo: DetalleCuadernilloFase1;
    };

export type PaginaPreviewEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'listo'; readonly url: string }
  | { readonly tipo: 'error'; readonly mensaje: string };

export type ReintentoCuadernilloEstado =
  | { readonly tipo: 'inactivo' }
  | { readonly tipo: 'enviando' }
  | { readonly tipo: 'error'; readonly mensaje: string };

interface ContextoCuadernillo {
  readonly paraleloId: string;
  readonly examenId: string;
  readonly cuadernilloId: string;
}

@Injectable()
export class CuadernilloSeguimientoStore {
  private readonly examenesApi = inject(ExamenesApiService);
  private readonly paralelosApi = inject(ParalelosApiService);
  private readonly authStore = inject(AuthSessionStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pollingIntervalMs = inject(POLLING_INTERVAL_MS);

  private readonly cargarDetalle$ = new Subject<{
    readonly contexto: ContextoCuadernillo;
    readonly silencioso: boolean;
    readonly manual?: boolean;
  }>();
  private readonly cargarExamen$ = new Subject<{
    readonly paraleloId: string;
    readonly examenId: string;
  }>();
  private readonly cargarNomina$ = new Subject<string>();
  private readonly cargarPagina$ = new Subject<{
    readonly contexto: ContextoCuadernillo;
    readonly numero: number;
  }>();
  private readonly reintentar$ = new Subject<ContextoCuadernillo>();

  private readonly _detalle = signal<CuadernilloDetalleEstado>({
    tipo: 'cargando',
  });
  private readonly _examen = signal<DetalleExamenFase1 | null>(null);
  private readonly _nomina = signal<readonly InscripcionFase1[]>([]);
  private readonly _paginasPreview = signal<
    Readonly<Record<number, PaginaPreviewEstado>>
  >({});
  private readonly _reintento = signal<ReintentoCuadernilloEstado>({
    tipo: 'inactivo',
  });
  private readonly _actualizandoDetalle = signal(false);
  private readonly _errorActualizacion = signal<string | null>(null);

  private contextoActual: ContextoCuadernillo | null = null;
  private urlsActivas: string[] = [];

  readonly detalle = this._detalle.asReadonly();
  readonly examen = this._examen.asReadonly();
  readonly paginasPreview = this._paginasPreview.asReadonly();
  readonly reintento = this._reintento.asReadonly();
  readonly actualizandoDetalle = this._actualizandoDetalle.asReadonly();
  readonly errorActualizacion = this._errorActualizacion.asReadonly();

  readonly estudiante = computed<InscripcionFase1 | null>(() => {
    const estado = this._detalle();
    if (estado.tipo !== 'cargado') {
      return null;
    }
    return (
      this._nomina().find(
        (item) => item.id === estado.cuadernillo.inscripcionId,
      ) ?? null
    );
  });

  readonly procesoActivo = computed(() => {
    const estado = this._detalle();
    if (estado.tipo !== 'cargado') {
      return false;
    }
    return ESTADOS_CUADERNILLO_VISUAL[estado.cuadernillo.estado].activo;
  });

  readonly puedeReintentar = computed(() => {
    const estado = this._detalle();
    if (estado.tipo !== 'cargado') {
      return false;
    }
    const { estado: etapa, incidencia } = estado.cuadernillo;
    return (
      (etapa === 'FALLIDO' || etapa === 'REQUIERE_REVISION') &&
      incidencia[0]?.reintentable === true
    );
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.revocarUrls();
    });

    this.cargarDetalle$
      .pipe(
        switchMap(({ contexto, silencioso, manual }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          const estadoActual = this._detalle();
          const mismoCuadernilloCargado =
            estadoActual.tipo === 'cargado' &&
            estadoActual.cuadernillo.id === contexto.cuadernilloId;

          if (manual) {
            this._actualizandoDetalle.set(true);
            this._errorActualizacion.set(null);
          } else if (!silencioso && !mismoCuadernilloCargado) {
            this._detalle.set({ tipo: 'cargando' });
            this._errorActualizacion.set(null);
          }

          return this.examenesApi
            .obtenerCuadernillo(
              contexto.paraleloId,
              contexto.examenId,
              contexto.cuadernilloId,
            )
            .pipe(
              tap((cuadernillo) => {
                const eraInicial = !silencioso && !mismoCuadernilloCargado;
                this._actualizandoDetalle.set(false);
                this._errorActualizacion.set(null);
                this._detalle.set({ tipo: 'cargado', cuadernillo });
                if (eraInicial) {
                  this.cargarExamen$.next({
                    paraleloId: contexto.paraleloId,
                    examenId: contexto.examenId,
                  });
                  this.cargarNomina$.next(contexto.paraleloId);
                }
              }),
              catchError((err: unknown) => {
                this._actualizandoDetalle.set(false);
                const errorHttp = leerErrorHttp(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirigirPorNoAutorizado();
                  return EMPTY;
                }
                if (mismoCuadernilloCargado) {
                  if (manual) {
                    this._errorActualizacion.set(
                      errorHttp.message ??
                        'No se pudo actualizar el estado del cuadernillo. Intenta nuevamente.',
                    );
                  }
                  return EMPTY;
                }
                if (errorHttp.status === 400) {
                  this._detalle.set({ tipo: 'invalido' });
                  return EMPTY;
                }
                if (errorHttp.status === 404) {
                  this._detalle.set({ tipo: 'no-encontrado' });
                  return EMPTY;
                }
                this._detalle.set({
                  tipo: 'error',
                  mensaje:
                    errorHttp.message ??
                    'No se pudo consultar el estado del cuadernillo.',
                });
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.cargarExamen$
      .pipe(
        switchMap(({ paraleloId, examenId }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          return this.examenesApi.obtenerExamen(paraleloId, examenId).pipe(
            tap((examen) => this._examen.set(examen)),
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
          return this.paralelosApi.listarNomina(paraleloId).pipe(
            tap((inscripciones) => this._nomina.set(inscripciones)),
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

    this.cargarPagina$
      .pipe(
        mergeMap(({ contexto, numero }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._paginasPreview.update((prev) => ({
            ...prev,
            [numero]: { tipo: 'cargando' },
          }));
          return this.examenesApi
            .obtenerPaginaCuadernillo(
              contexto.paraleloId,
              contexto.examenId,
              contexto.cuadernilloId,
              numero,
            )
            .pipe(
              tap((blob) => {
                if (
                  !this.contextoActual ||
                  this.contextoActual.cuadernilloId !== contexto.cuadernilloId
                ) {
                  return;
                }
                const url = URL.createObjectURL(blob);
                this.urlsActivas.push(url);
                this._paginasPreview.update((prev) => ({
                  ...prev,
                  [numero]: { tipo: 'listo', url },
                }));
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
                      this.contextoActual.cuadernilloId !==
                        contexto.cuadernilloId
                    ) {
                      return EMPTY;
                    }
                    this._paginasPreview.update((prev) => ({
                      ...prev,
                      [numero]: {
                        tipo: 'error',
                        mensaje:
                          errorHttp.message ??
                          'No se pudo cargar la fotografía original.',
                      },
                    }));
                    return EMPTY;
                  }),
                ),
              ),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.reintentar$
      .pipe(
        exhaustMap((contexto) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._reintento.set({ tipo: 'enviando' });
          return this.examenesApi
            .reintentarCuadernillo(
              contexto.paraleloId,
              contexto.examenId,
              contexto.cuadernilloId,
            )
            .pipe(
              tap((actualizado) => {
                const estadoActual = this._detalle();
                if (
                  estadoActual.tipo === 'cargado' &&
                  estadoActual.cuadernillo.id === actualizado.id
                ) {
                  this._detalle.set({
                    tipo: 'cargado',
                    cuadernillo: {
                      ...estadoActual.cuadernillo,
                      estado: actualizado.estado,
                      actualizadoEn: actualizado.actualizadoEn,
                      incidencia: [],
                    },
                  });
                }
                this._reintento.set({ tipo: 'inactivo' });
                this.cargarDetalle$.next({ contexto, silencioso: true });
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
                  this._reintento.set({ tipo: 'inactivo' });
                  this.cargarDetalle$.next({ contexto, silencioso: true });
                  return EMPTY;
                }
                this._reintento.set({
                  tipo: 'error',
                  mensaje:
                    errorHttp.message ??
                    'No se pudo solicitar el reintento del cuadernillo.',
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
      if (
        !this.contextoActual ||
        !this.procesoActivo() ||
        this._actualizandoDetalle() ||
        this.authStore.ocultarContenidoAcademico()
      ) {
        return;
      }
      this.cargarDetalle$.next({
        contexto: this.contextoActual,
        silencioso: true,
      });
    });
  }

  cargar(paraleloId: string, examenId: string, cuadernilloId: string): void {
    const pId = paraleloId.trim();
    const eId = examenId.trim();
    const cId = cuadernilloId.trim();
    const cambio =
      !this.contextoActual ||
      this.contextoActual.paraleloId !== pId ||
      this.contextoActual.examenId !== eId ||
      this.contextoActual.cuadernilloId !== cId;

    if (cambio) {
      this.revocarUrls();
      this._paginasPreview.set({});
      this._reintento.set({ tipo: 'inactivo' });
      this._actualizandoDetalle.set(false);
      this._errorActualizacion.set(null);
      this._examen.set(null);
    }

    if (!pId || !eId || !cId) {
      this.contextoActual = null;
      this._detalle.set({ tipo: 'invalido' });
      return;
    }

    const contexto: ContextoCuadernillo = {
      paraleloId: pId,
      examenId: eId,
      cuadernilloId: cId,
    };
    this.contextoActual = contexto;
    this.cargarDetalle$.next({ contexto, silencioso: false });
  }

  actualizarEstado(): void {
    if (!this.contextoActual) {
      return;
    }
    const yaCargado = this._detalle().tipo === 'cargado';
    this.cargarDetalle$.next({
      contexto: this.contextoActual,
      silencioso: yaCargado,
      manual: yaCargado,
    });
  }

  verPagina(numero: number): void {
    if (!this.contextoActual) {
      return;
    }
    const actual = this._paginasPreview()[numero];
    if (actual?.tipo === 'cargando' || actual?.tipo === 'listo') {
      return;
    }
    this.cargarPagina$.next({ contexto: this.contextoActual, numero });
  }

  solicitarReintento(): void {
    if (this.contextoActual && this.puedeReintentar()) {
      this.reintentar$.next(this.contextoActual);
    }
  }

  private revocarUrls(): void {
    for (const url of this.urlsActivas) {
      URL.revokeObjectURL(url);
    }
    this.urlsActivas = [];
  }
}
