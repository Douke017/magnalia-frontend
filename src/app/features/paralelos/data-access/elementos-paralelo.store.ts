import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, exhaustMap, switchMap, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { ElementoFase1 } from '../../../core/contracts/openapi.generated';
import { leerErrorHttp } from '../../../core/http/http-error.util';
import { ParalelosApiService } from './paralelos-api.service';

export const MIN_ELEMENTOS_COMPETENCIA = 3;
export const MAX_ELEMENTOS_COMPETENCIA = 4;

export type ElementosListaEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'cargado'; readonly elementos: readonly ElementoFase1[] };

export type AltaElementoEstado =
  | { readonly tipo: 'inactivo' }
  | { readonly tipo: 'guardando'; readonly borradorId: number }
  | {
      readonly tipo: 'guardado';
      readonly borradorId: number | null;
      readonly mensaje: string;
      readonly valorEnviado: string;
    }
  | {
      readonly tipo: 'error';
      readonly borradorId: number | null;
      readonly mensaje: string;
    };

@Injectable()
export class ElementosParaleloStore {
  private readonly api = inject(ParalelosApiService);
  private readonly authStore = inject(AuthSessionStore);

  private readonly cargar$ = new Subject<{
    readonly paraleloId: string;
    readonly mantenerListaActual: boolean;
  }>();
  private readonly crear$ = new Subject<{
    readonly paraleloId: string;
    readonly borradorId: number;
    readonly valorCrudo: string;
    readonly nombre: string;
  }>();
  private readonly eliminar$ = new Subject<{
    readonly paraleloId: string;
    readonly elementoId: string;
    readonly nombre: string;
  }>();

  private readonly _estado = signal<ElementosListaEstado>({ tipo: 'cargando' });
  private readonly _alta = signal<AltaElementoEstado>({ tipo: 'inactivo' });
  private readonly _eliminandoId = signal<string | null>(null);
  private readonly _errorActualizacion = signal<string | null>(null);
  private paraleloIdActual = '';

  readonly estado = this._estado.asReadonly();
  readonly alta = this._alta.asReadonly();
  readonly eliminandoId = this._eliminandoId.asReadonly();
  readonly errorActualizacion = this._errorActualizacion.asReadonly();
  readonly totalElementos = computed(() => {
    const actual = this._estado();
    return actual.tipo === 'cargado' ? actual.elementos.length : 0;
  });
  readonly cupoCompleto = computed(
    () => this.totalElementos() >= MAX_ELEMENTOS_COMPETENCIA,
  );

  constructor() {
    this.cargar$
      .pipe(
        switchMap(({ paraleloId, mantenerListaActual }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          const idLimpio = paraleloId.trim();
          if (idLimpio !== this.paraleloIdActual) {
            this._alta.set({ tipo: 'inactivo' });
            this._eliminandoId.set(null);
          }
          this._errorActualizacion.set(null);
          this.paraleloIdActual = idLimpio;
          if (!idLimpio) {
            this._estado.set({ tipo: 'vacio' });
            return EMPTY;
          }

          if (!mantenerListaActual) {
            this._estado.set({ tipo: 'cargando' });
          }

          return this.api.listarElementos(idLimpio).pipe(
            tap((elementos) => {
              if (elementos.length === 0) {
                this._estado.set({ tipo: 'vacio' });
                return;
              }
              this._estado.set({ tipo: 'cargado', elementos });
            }),
            catchError((err: unknown) => {
              const errorHttp = leerErrorHttp(err);
              if (errorHttp.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }
              const estadoActual = this._estado().tipo;
              if (
                mantenerListaActual &&
                (estadoActual === 'cargado' || estadoActual === 'vacio')
              ) {
                this._errorActualizacion.set(
                  'No se pudo actualizar la lista de elementos. Puedes reintentar la lectura sin volver a guardar.',
                );
                return EMPTY;
              }
              this._estado.set({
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

    this.crear$
      .pipe(
        exhaustMap(({ paraleloId, borradorId, valorCrudo, nombre }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._alta.set({ tipo: 'guardando', borradorId });
          return this.api.crearElemento(paraleloId, { nombre }).pipe(
            tap((creado) => {
              if (paraleloId !== this.paraleloIdActual) {
                return;
              }
              const actual = this._estado();
              const listaActual =
                actual.tipo === 'cargado' ? actual.elementos : [];
              const yaExiste = listaActual.some(
                (item) => item.id === creado.id,
              );

              if (!yaExiste) {
                this._estado.set({
                  tipo: 'cargado',
                  elementos: [...listaActual, creado],
                });
              }

              this._alta.set({
                tipo: 'guardado',
                borradorId,
                valorEnviado: valorCrudo,
                mensaje: yaExiste
                  ? `El elemento «${creado.nombre}» ya estaba registrado en este paralelo.`
                  : `Se registró el elemento «${creado.nombre}».`,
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
              this._alta.set({
                tipo: 'error',
                borradorId,
                mensaje:
                  errorHttp.message ??
                  'No se pudo guardar el elemento. Intenta nuevamente.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.eliminar$
      .pipe(
        exhaustMap(({ paraleloId, elementoId, nombre }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._eliminandoId.set(elementoId);
          return this.api.eliminarElemento(paraleloId, elementoId).pipe(
            tap(() => {
              if (paraleloId === this.paraleloIdActual) {
                const actual = this._estado();
                if (actual.tipo === 'cargado') {
                  const restantes = actual.elementos.filter(
                    (item) => item.id !== elementoId,
                  );
                  this._estado.set(
                    restantes.length === 0
                      ? { tipo: 'vacio' }
                      : { tipo: 'cargado', elementos: restantes },
                  );
                }
                this._alta.set({
                  tipo: 'guardado',
                  borradorId: null,
                  valorEnviado: '',
                  mensaje: `Se quitó el elemento «${nombre}».`,
                });
              }
              this._eliminandoId.set(null);
              if (paraleloId === this.paraleloIdActual) {
                this.cargar$.next({
                  paraleloId,
                  mantenerListaActual: true,
                });
              }
            }),
            catchError((err: unknown) => {
              this._eliminandoId.set(null);
              const errorHttp = leerErrorHttp(err);
              if (errorHttp.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }
              this._alta.set({
                tipo: 'error',
                borradorId: null,
                mensaje:
                  errorHttp.message ??
                  'No se pudo quitar el elemento. Intenta nuevamente.',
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
    this.cargar$.next({ paraleloId, mantenerListaActual: false });
  }

  reintentar(): void {
    const estadoActual = this._estado().tipo;
    this.cargar$.next({
      paraleloId: this.paraleloIdActual,
      mantenerListaActual:
        estadoActual === 'cargado' || estadoActual === 'vacio',
    });
  }

  agregar(borradorId: number, valorCrudo: string): void {
    const nombre = valorCrudo.trim();
    if (!nombre || !this.paraleloIdActual || this._eliminandoId() !== null) {
      return;
    }
    if (this.totalElementos() >= MAX_ELEMENTOS_COMPETENCIA) {
      this._alta.set({
        tipo: 'error',
        borradorId,
        mensaje: `Este paralelo ya alcanzó el máximo de ${MAX_ELEMENTOS_COMPETENCIA} elementos de competencia.`,
      });
      return;
    }
    this.crear$.next({
      paraleloId: this.paraleloIdActual,
      borradorId,
      valorCrudo,
      nombre,
    });
  }

  eliminar(elemento: ElementoFase1): void {
    if (
      !this.paraleloIdActual ||
      this._eliminandoId() !== null ||
      this._alta().tipo === 'guardando'
    ) {
      return;
    }
    this.eliminar$.next({
      paraleloId: this.paraleloIdActual,
      elementoId: elemento.id,
      nombre: elemento.nombre,
    });
  }

  limpiarEstadoAlta(): void {
    if (this._alta().tipo === 'error' || this._alta().tipo === 'guardado') {
      this._alta.set({ tipo: 'inactivo' });
    }
  }
}
