import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, switchMap, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { ParaleloResumen } from './paralelo-resumen.model';
import { ParalelosApiService } from './paralelos-api.service';

export type MisParalelosEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'error' }
  | {
      readonly tipo: 'cargado';
      readonly paralelos: readonly ParaleloResumen[];
    };

@Injectable()
export class MisParalelosStore {
  private readonly api = inject(ParalelosApiService);
  private readonly authStore = inject(AuthSessionStore);

  private readonly recargar$ = new Subject<void>();
  private readonly _estado = signal<MisParalelosEstado>({ tipo: 'cargando' });

  readonly estado = this._estado.asReadonly();
  readonly totalParalelos = computed(() => {
    const actual = this._estado();
    return actual.tipo === 'cargado' ? actual.paralelos.length : 0;
  });

  constructor() {
    this.recargar$
      .pipe(
        switchMap(() => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }

          this._estado.set({ tipo: 'cargando' });
          return this.api.listarParalelos().pipe(
            tap((lista) => {
              this._estado.set(
                lista.length === 0
                  ? { tipo: 'vacio' }
                  : { tipo: 'cargado', paralelos: lista },
              );
            }),
            catchError((err: unknown) => {
              if (err instanceof HttpErrorResponse && err.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }
              this._estado.set({ tipo: 'error' });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  cargar(): void {
    this.recargar$.next();
  }
}
