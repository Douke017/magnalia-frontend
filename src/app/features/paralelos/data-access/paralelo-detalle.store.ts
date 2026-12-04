import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, switchMap, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { ParaleloResumen } from './paralelo-resumen.model';
import { ParalelosApiService } from './paralelos-api.service';

export type ParaleloDetalleEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'invalido' }
  | { readonly tipo: 'no-encontrado' }
  | { readonly tipo: 'error' }
  | { readonly tipo: 'cargado'; readonly paralelo: ParaleloResumen };

@Injectable()
export class ParaleloDetalleStore {
  private readonly api = inject(ParalelosApiService);
  private readonly authStore = inject(AuthSessionStore);

  private readonly solicitud$ = new Subject<string>();
  private readonly _estado = signal<ParaleloDetalleEstado>({ tipo: 'cargando' });
  private ultimoId = '';

  readonly estado = this._estado.asReadonly();

  constructor() {
    this.solicitud$
      .pipe(
        switchMap((idCrudo) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }

          const idLimpio = idCrudo.trim();
          this.ultimoId = idLimpio;
          if (!idLimpio) {
            this._estado.set({ tipo: 'invalido' });
            return EMPTY;
          }

          this._estado.set({ tipo: 'cargando' });
          return this.api.obtenerParalelo(idLimpio).pipe(
            tap((detalle) => {
              this._estado.set({ tipo: 'cargado', paralelo: detalle });
            }),
            catchError((err: unknown) => {
              if (err instanceof HttpErrorResponse) {
                if (err.status === 401) {
                  this.authStore.redirigirPorNoAutorizado();
                  return EMPTY;
                }
                if (err.status === 400) {
                  this._estado.set({ tipo: 'invalido' });
                  return EMPTY;
                }
                if (err.status === 404) {
                  this._estado.set({ tipo: 'no-encontrado' });
                  return EMPTY;
                }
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

  cargar(id: string): void {
    this.solicitud$.next(id);
  }

  reintentar(): void {
    this.solicitud$.next(this.ultimoId);
  }
}
