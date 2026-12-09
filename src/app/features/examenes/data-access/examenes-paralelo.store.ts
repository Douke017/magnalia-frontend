import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { EMPTY, Subject, catchError, exhaustMap, switchMap, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { ElementoFase1 } from '../../../core/contracts/openapi.generated';
import { leerErrorHttp } from '../../../core/http/http-error.util';
import { ParalelosApiService } from '../../paralelos/data-access/paralelos-api.service';
import { ExamenesApiService } from './examenes-api.service';
import {
  type CargaEnunciadoPayload,
  type ExamenFase1,
  LIMITES_EXAMENES,
  generarIdempotencyKey,
} from './examenes-contract.types';

export type ElementosSelectEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'cargado'; readonly elementos: readonly ElementoFase1[] };

export type ExamenesListaEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'cargado'; readonly examenes: readonly ExamenFase1[] };

export type EnvioExamenEstado =
  | { readonly tipo: 'inactivo' }
  | { readonly tipo: 'enviando' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'sin-confirmar'; readonly mensaje: string };

const TIPOS_MIME_ENUNCIADO = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

function validarEnunciadoBasico(payload: CargaEnunciadoPayload): string | null {
  if (payload.archivo.size === 0) {
    return 'El archivo del enunciado está vacío. Selecciona un PDF, JPG o PNG válido.';
  }
  if (payload.archivo.size > LIMITES_EXAMENES.ENUNCIADO_MAX_BYTES) {
    return 'El enunciado supera el límite permitido de 16 MiB.';
  }
  const nombre = payload.archivo.name.trim().toLowerCase();
  const mime = payload.archivo.type.trim().toLowerCase();
  const extensionValida =
    nombre.endsWith('.pdf') ||
    nombre.endsWith('.jpg') ||
    nombre.endsWith('.jpeg') ||
    nombre.endsWith('.png');
  if (!extensionValida && !TIPOS_MIME_ENUNCIADO.has(mime)) {
    return 'Formato no admitido. Sube el enunciado en PDF, JPG o PNG.';
  }
  if (
    payload.puntajeMaximo !== null &&
    (!Number.isFinite(payload.puntajeMaximo) ||
      payload.puntajeMaximo <= 0 ||
      payload.puntajeMaximo > LIMITES_EXAMENES.PUNTAJE_MAXIMO_LIMITE)
  ) {
    return 'El puntaje máximo debe ser mayor a 0 y hasta 1000.';
  }
  return null;
}

function huellaEnunciado(payload: CargaEnunciadoPayload): string {
  return [
    payload.elementoId,
    payload.titulo,
    payload.puntajeMaximo ?? '',
    payload.archivo.name,
    payload.archivo.size,
    payload.archivo.lastModified,
  ].join('|');
}

@Injectable()
export class ExamenesParaleloStore {
  private readonly examenesApi = inject(ExamenesApiService);
  private readonly paralelosApi = inject(ParalelosApiService);
  private readonly authStore = inject(AuthSessionStore);
  private readonly router = inject(Router);

  private readonly cargarElementos$ = new Subject<string>();
  private readonly cargarExamenes$ = new Subject<{
    readonly paraleloId: string;
    readonly avisoALimpiar?: EnvioExamenEstado;
  }>();
  private readonly enviarExamen$ = new Subject<{
    readonly paraleloId: string;
    readonly payload: CargaEnunciadoPayload;
    readonly idempotencyKey: string;
    readonly inscripcionId: string | null;
  }>();

  private readonly _elementos = signal<ElementosSelectEstado>({
    tipo: 'cargando',
  });
  private readonly _examenes = signal<ExamenesListaEstado>({
    tipo: 'cargando',
  });
  private readonly _envio = signal<EnvioExamenEstado>({ tipo: 'inactivo' });

  private paraleloIdActual = '';
  private intentoActual: { huella: string; clave: string } | null = null;

  readonly elementos = this._elementos.asReadonly();
  readonly examenes = this._examenes.asReadonly();
  readonly envio = this._envio.asReadonly();

  readonly nombresElementosPorId = computed<ReadonlyMap<string, string>>(() => {
    const estado = this._elementos();
    if (estado.tipo !== 'cargado') {
      return new Map();
    }
    return new Map(estado.elementos.map((el) => [el.id, el.nombre]));
  });

  constructor() {
    this.cargarElementos$
      .pipe(
        switchMap((paraleloId) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._elementos.set({ tipo: 'cargando' });
          return this.paralelosApi.listarElementos(paraleloId).pipe(
            tap((lista) => {
              if (lista.length === 0) {
                this._elementos.set({ tipo: 'vacio' });
                return;
              }
              this._elementos.set({ tipo: 'cargado', elementos: lista });
            }),
            catchError((err: unknown) => {
              const errorHttp = leerErrorHttp(err);
              if (errorHttp.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }
              this._elementos.set({
                tipo: 'error',
                mensaje:
                  errorHttp.message ??
                  'No se pudieron cargar los elementos de competencia de este paralelo.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.cargarExamenes$
      .pipe(
        switchMap(({ paraleloId, avisoALimpiar }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._examenes.set({ tipo: 'cargando' });
          return this.examenesApi.listarExamenes(paraleloId).pipe(
            tap((lista) => {
              if (avisoALimpiar && this._envio() === avisoALimpiar) {
                this._envio.set({ tipo: 'inactivo' });
                this.intentoActual = null;
              }
              if (lista.length === 0) {
                this._examenes.set({ tipo: 'vacio' });
                return;
              }
              this._examenes.set({ tipo: 'cargado', examenes: lista });
            }),
            catchError((err: unknown) => {
              const errorHttp = leerErrorHttp(err);
              if (errorHttp.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }
              this._examenes.set({
                tipo: 'error',
                mensaje:
                  errorHttp.message ??
                  'No se pudieron consultar los exámenes de este paralelo.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.enviarExamen$
      .pipe(
        exhaustMap(({ paraleloId, payload, idempotencyKey, inscripcionId }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }

          const errorBasico = validarEnunciadoBasico(payload);
          if (errorBasico) {
            this._envio.set({ tipo: 'error', mensaje: errorBasico });
            return EMPTY;
          }

          this._envio.set({ tipo: 'enviando' });
          return this.examenesApi
            .registrarExamen(paraleloId, payload, idempotencyKey)
            .pipe(
              tap((examen) => {
                if (paraleloId !== this.paraleloIdActual) {
                  return;
                }
                this.intentoActual = null;
                this._envio.set({ tipo: 'inactivo' });
                const destino = [
                  '/paralelos',
                  paraleloId,
                  'examenes',
                  examen.id,
                ];
                if (inscripcionId) {
                  void this.router.navigate(destino, {
                    queryParams: { inscripcionId },
                  });
                } else {
                  void this.router.navigate(destino);
                }
              }),
              catchError((err: unknown) => {
                const errorHttp = leerErrorHttp(err);
                if (errorHttp.status === 401) {
                  this.authStore.redirigirPorNoAutorizado();
                  return EMPTY;
                }
                if (errorHttp.status === 0 || errorHttp.status >= 500) {
                  this._envio.set({
                    tipo: 'sin-confirmar',
                    mensaje:
                      'No se recibió confirmación del servidor. Puedes reintentar con la misma clave o consultar la lista de exámenes para verificar si ya fue registrado.',
                  });
                  return EMPTY;
                }
                if (
                  errorHttp.status === 409 &&
                  errorHttp.codigo === 'CLAVE_REUTILIZADA'
                ) {
                  this.intentoActual = null;
                  this._envio.set({
                    tipo: 'error',
                    mensaje:
                      errorHttp.message ??
                      'La clave de envío ya fue utilizada con otros datos. Revisa la lista de exámenes o vuelve a enviar como nuevo intento.',
                  });
                  this.cargarExamenes$.next({ paraleloId });
                  return EMPTY;
                }
                this.intentoActual = null;
                this._envio.set({
                  tipo: 'error',
                  mensaje:
                    errorHttp.message ??
                    'No se pudo registrar el examen. Revisa el enunciado y los datos ingresados.',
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
    const idLimpio = paraleloId.trim();
    if (idLimpio !== this.paraleloIdActual) {
      this.intentoActual = null;
      this._envio.set({ tipo: 'inactivo' });
    }
    this.paraleloIdActual = idLimpio;
    if (!idLimpio) {
      this._elementos.set({ tipo: 'vacio' });
      this._examenes.set({ tipo: 'vacio' });
      return;
    }
    this.cargarElementos$.next(idLimpio);
    this.cargarExamenes$.next({ paraleloId: idLimpio });
  }

  reintentarElementos(): void {
    if (this.paraleloIdActual) {
      this.cargarElementos$.next(this.paraleloIdActual);
    }
  }

  reintentarExamenes(): void {
    if (!this.paraleloIdActual) {
      return;
    }
    const actual = this._envio();
    this.cargarExamenes$.next({
      paraleloId: this.paraleloIdActual,
      avisoALimpiar: actual.tipo === 'sin-confirmar' ? actual : undefined,
    });
  }

  registrar(
    payload: CargaEnunciadoPayload,
    inscripcionId: string | null = null,
  ): boolean {
    if (!this.paraleloIdActual || this._envio().tipo === 'enviando') {
      return false;
    }
    const huella = huellaEnunciado(payload);
    if (!this.intentoActual || this.intentoActual.huella !== huella) {
      this.intentoActual = { huella, clave: generarIdempotencyKey() };
    }
    this.enviarExamen$.next({
      paraleloId: this.paraleloIdActual,
      payload,
      idempotencyKey: this.intentoActual.clave,
      inscripcionId: inscripcionId?.trim() || null,
    });
    return true;
  }

  invalidarIntento(): void {
    this.intentoActual = null;
    if (
      this._envio().tipo === 'error' ||
      this._envio().tipo === 'sin-confirmar'
    ) {
      this._envio.set({ tipo: 'inactivo' });
    }
  }
}
