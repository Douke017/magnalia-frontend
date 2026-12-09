import { DOCUMENT, DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  filter,
  finalize,
  from,
  fromEvent,
  merge,
  mergeMap,
  switchMap,
  takeUntil,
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

type DescargaInformeEstado =
  | { readonly tipo: 'inactivo' | 'descargando' }
  | { readonly tipo: 'error' | 'pendiente'; readonly mensaje: string };

interface ContextoCuadernillo {
  readonly paraleloId: string;
  readonly examenId: string;
  readonly cuadernilloId: string;
}

function nombreInforme(disposicion: string | null): string {
  const partes = /^\s*attachment\s*;\s*filename\s*=\s*(?:"([^"]+)"|([^;\s]+))(?:\s*;|\s*$)/i.exec(
    disposicion ?? '',
  );
  const nombre = partes?.[1] ?? partes?.[2] ?? '';
  const reservado = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\.pdf$/i;
  return /^[a-z0-9][a-z0-9 _-]{0,95}\.pdf$/i.test(nombre) && !reservado.test(nombre)
    ? nombre
    : 'informe-cuadernillo.pdf';
}

@Injectable()
export class CuadernilloSeguimientoStore {
  private readonly examenesApi = inject(ExamenesApiService);
  private readonly paralelosApi = inject(ParalelosApiService);
  private readonly authStore = inject(AuthSessionStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly pollingIntervalMs = inject(POLLING_INTERVAL_MS);
  private readonly cancelarContexto$ = new Subject<void>();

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
  private readonly descargarInforme$ = new Subject<ContextoCuadernillo>();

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
  private readonly _descargaInforme = signal<DescargaInformeEstado>({ tipo: 'inactivo' });
  private readonly _actualizandoDetalle = signal(false);
  private readonly _errorActualizacion = signal<string | null>(null);

  private contextoActual: ContextoCuadernillo | null = null;
  private urlsActivas: string[] = [];

  readonly detalle = this._detalle.asReadonly();
  readonly examen = this._examen.asReadonly();
  readonly paginasPreview = this._paginasPreview.asReadonly();
  readonly reintento = this._reintento.asReadonly();
  readonly descargaInforme = this._descargaInforme.asReadonly();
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
      incidencia.some((item) => item.reintentable)
    );
  });

  readonly mostrarDescargaInforme = computed(() => {
    const detalle = this._detalle();
    return (
      detalle.tipo === 'cargado' &&
      detalle.cuadernillo.estado === 'LISTO' &&
      detalle.cuadernillo.informeDisponible &&
      !this.authStore.ocultarContenidoAcademico()
    );
  });

  readonly puedeDescargarInforme = computed(() => {
    const { tipo } = this._descargaInforme();
    return (
      this.mostrarDescargaInforme() &&
      tipo !== 'pendiente' &&
      tipo !== 'descargando' &&
      !this._actualizandoDetalle()
    );
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.revocarUrls();
    });

    toObservable(this.authStore.ocultarContenidoAcademico)
      .pipe(filter(Boolean), takeUntilDestroyed())
      .subscribe(() => {
        this.cancelarContexto$.next();
        this.revocarUrls();
        this._paginasPreview.set({});
        this._descargaInforme.set({ tipo: 'inactivo' });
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
                if (
                  cuadernillo.estado === 'LISTO' &&
                  cuadernillo.informeDisponible &&
                  this._descargaInforme().tipo === 'pendiente'
                ) {
                  this._descargaInforme.set({ tipo: 'inactivo' });
                }
                const cambioDeEtapa =
                  estadoActual.tipo === 'cargado' &&
                  estadoActual.cuadernillo.estado !== cuadernillo.estado;
                const requiereReferencia =
                  cuadernillo.estado === 'COMPARANDO' ||
                  cuadernillo.estado === 'GENERANDO_PDF' ||
                  cuadernillo.estado === 'LISTO' ||
                  cuadernillo.observaciones.length > 0;
                if (
                  eraInicial ||
                  ((cambioDeEtapa || manual) &&
                    requiereReferencia &&
                    this._examen()?.estadoReferencia !== 'LISTA')
                ) {
                  this.cargarExamen$.next({
                    paraleloId: contexto.paraleloId,
                    examenId: contexto.examenId,
                  });
                }
                if (eraInicial) {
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
              takeUntil(this.cancelarContexto$),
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
            takeUntil(this.cancelarContexto$),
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
            takeUntil(this.cancelarContexto$),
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
                if (this.authStore.ocultarContenidoAcademico()) {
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
                    if (this.authStore.ocultarContenidoAcademico()) {
                      return EMPTY;
                    }
                    if (errorHttp.status === 401) {
                      this.authStore.redirigirPorNoAutorizado();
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
              takeUntil(this.cancelarContexto$),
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
              takeUntil(this.cancelarContexto$),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.descargarInforme$
      .pipe(
        exhaustMap((contexto) => {
          this._descargaInforme.set({ tipo: 'descargando' });
          return this.examenesApi
            .descargarInformePdf(contexto.paraleloId, contexto.examenId, contexto.cuadernilloId)
            .pipe(
              tap(({ body, headers }) => {
                if (this.authStore.ocultarContenidoAcademico()) {
                  return;
                }
                if (!body?.size || body.type !== 'application/pdf') {
                  this._descargaInforme.set({
                    tipo: 'error',
                    mensaje: 'La respuesta no contiene un PDF válido. Intenta nuevamente.',
                  });
                  return;
                }
                this.guardarInforme(body, nombreInforme(headers.get('Content-Disposition')));
              }),
              catchError((error: unknown) =>
                from(leerErrorHttpAsync(error)).pipe(
                  tap(({ status, codigo }) => {
                    if (this.authStore.ocultarContenidoAcademico()) {
                      return;
                    }
                    if (status === 401) {
                      this.authStore.redirigirPorNoAutorizado();
                      return;
                    }
                    if (status === 409 && codigo === 'INFORME_PENDIENTE') {
                      this._descargaInforme.set({
                        tipo: 'pendiente',
                        mensaje:
                          'El informe aún no está disponible. Consulta el estado del cuadernillo.',
                      });
                      this.actualizarEstado();
                      return;
                    }
                    this._descargaInforme.set({
                      tipo: 'error',
                      mensaje:
                        status === 404
                          ? 'El informe solicitado no está disponible.'
                          : status === 503
                            ? 'La descarga no está disponible temporalmente. Intenta nuevamente.'
                            : 'No se pudo descargar el informe. Intenta nuevamente.',
                    });
                  }),
                ),
              ),
              takeUntil(this.cancelarContexto$),
              finalize(() => {
                if (this._descargaInforme().tipo === 'descargando') {
                  this._descargaInforme.set({ tipo: 'inactivo' });
                }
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
      this.cancelarContexto$.next();
      this.revocarUrls();
      this._paginasPreview.set({});
      this._reintento.set({ tipo: 'inactivo' });
      this._descargaInforme.set({ tipo: 'inactivo' });
      this._actualizandoDetalle.set(false);
      this._errorActualizacion.set(null);
      this._examen.set(null);
      this._nomina.set([]);
      this._detalle.set({ tipo: 'cargando' });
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

  solicitarDescargaInforme(): void {
    if (this.contextoActual && this.puedeDescargarInforme()) {
      this.descargarInforme$.next(this.contextoActual);
    }
  }

  private guardarInforme(pdf: Blob, nombre: string): void {
    const url = URL.createObjectURL(pdf);
    const enlace = this.document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    enlace.hidden = true;
    try {
      this.document.body.append(enlace);
      enlace.click();
    } finally {
      enlace.remove();
      // El navegador necesita leer la URL después de activar la descarga.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  private revocarUrls(): void {
    for (const url of this.urlsActivas) {
      URL.revokeObjectURL(url);
    }
    this.urlsActivas = [];
  }
}
