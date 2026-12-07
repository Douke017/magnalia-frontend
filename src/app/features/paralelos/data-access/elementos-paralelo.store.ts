import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, exhaustMap, switchMap, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { ElementoFase1 } from '../../../core/contracts/openapi.generated';
import { leerErrorHttp } from './http-error.util';
import { ParalelosApiService } from './paralelos-api.service';

export type ElementosListaEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'cargado'; readonly elementos: readonly ElementoFase1[] };

export type AltaElementoEstado =
  | { readonly tipo: 'inactivo' }
  | { readonly tipo: 'guardando' }
  | {
      readonly tipo: 'guardado';
      readonly mensaje: string;
      readonly valorEnviado: string;
    }
  | { readonly tipo: 'error'; readonly mensaje: string };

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
    readonly valorCrudo: string;
    readonly nombre: string;
  }>();

  private readonly _estado = signal<ElementosListaEstado>({ tipo: 'cargando' });
  private readonly _alta = signal<AltaElementoEstado>({ tipo: 'inactivo' });
  private readonly _errorActualizacion = signal<string | null>(null);
  private paraleloIdActual = '';

  readonly estado = this._estado.asReadonly();
  readonly alta = this._alta.asReadonly();
  readonly errorActualizacion = this._errorActualizacion.asReadonly();
  readonly totalElementos = computed(() => {
    const actual = this._estado();
    return actual.tipo === 'cargado' ? actual.elementos.length : 0;
  });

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
              if (mantenerListaActual && this._estado().tipo === 'cargado') {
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
        exhaustMap(({ paraleloId, valorCrudo, nombre }) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._alta.set({ tipo: 'guardando' });
          return this.api.crearElemento(paraleloId, { nombre }).pipe(
            tap((creado) => {
              if (paraleloId !== this.paraleloIdActual) {
                return;
              }
              const actual = this._estado();
              const yaExiste =
                actual.tipo === 'cargado' &&
                actual.elementos.some((item) => item.id === creado.id);

              this._alta.set({
                tipo: 'guardado',
                valorEnviado: valorCrudo,
                mensaje: yaExiste
                  ? `El elemento «${creado.nombre}» ya estaba registrado en este paralelo.`
                  : `Se registró el elemento «${creado.nombre}».`,
              });

              // La lista tiene una sola autoridad: esta lectura cancela cualquier GET anterior en vuelo.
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
  }

  cargar(paraleloId: string): void {
    this.cargar$.next({ paraleloId, mantenerListaActual: false });
  }

  reintentar(): void {
    this.cargar$.next({
      paraleloId: this.paraleloIdActual,
      mantenerListaActual: false,
    });
  }

  agregar(valorCrudo: string): void {
    const nombre = valorCrudo.trim();
    if (!nombre || !this.paraleloIdActual) {
      return;
    }
    this.crear$.next({
      paraleloId: this.paraleloIdActual,
      valorCrudo,
      nombre,
    });
  }

  limpiarEstadoAlta(): void {
    if (this._alta().tipo === 'error' || this._alta().tipo === 'guardado') {
      this._alta.set({ tipo: 'inactivo' });
    }
  }
}
