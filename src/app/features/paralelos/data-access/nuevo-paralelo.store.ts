import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { EMPTY, Subject, catchError, exhaustMap, switchMap, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type {
  AltaParalelo,
  SemestreFase1,
} from '../../../core/contracts/openapi.generated';
import { leerErrorHttp } from '../../../core/http/http-error.util';
import { ParalelosApiService } from './paralelos-api.service';

export type SemestresEstado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'vacio' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'cargado'; readonly semestres: readonly SemestreFase1[] };

export type EnvioParaleloEstado =
  | { readonly tipo: 'inactivo' }
  | { readonly tipo: 'enviando' }
  | {
      readonly tipo: 'error';
      readonly mensaje: string;
      readonly permiteRecargarSemestres: boolean;
    };

@Injectable()
export class NuevoParaleloStore {
  private readonly api = inject(ParalelosApiService);
  private readonly authStore = inject(AuthSessionStore);
  private readonly router = inject(Router);

  private readonly cargarSemestres$ = new Subject<void>();
  private readonly enviarParalelo$ = new Subject<AltaParalelo>();

  private readonly _semestres = signal<SemestresEstado>({ tipo: 'cargando' });
  private readonly _envio = signal<EnvioParaleloEstado>({ tipo: 'inactivo' });

  readonly semestres = this._semestres.asReadonly();
  readonly envio = this._envio.asReadonly();

  constructor() {
    this.cargarSemestres$
      .pipe(
        switchMap(() => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._semestres.set({ tipo: 'cargando' });
          return this.api.listarSemestres().pipe(
            tap((lista) => {
              if (lista.length === 0) {
                this._semestres.set({ tipo: 'vacio' });
                return;
              }
              this._semestres.set({ tipo: 'cargado', semestres: lista });
            }),
            catchError((err: unknown) => {
              const errorHttp = leerErrorHttp(err);
              if (errorHttp.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }
              this._semestres.set({
                tipo: 'error',
                mensaje:
                  errorHttp.message ??
                  'No se pudo obtener el catálogo de semestres. Verifica tu conexión e intenta nuevamente.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.enviarParalelo$
      .pipe(
        exhaustMap((payload) => {
          if (this.authStore.ocultarContenidoAcademico()) {
            return EMPTY;
          }
          this._envio.set({ tipo: 'enviando' });
          return this.api.crearParalelo(payload).pipe(
            tap((paralelo) => {
              this._envio.set({ tipo: 'inactivo' });
              void this.router.navigate(['/paralelos', paralelo.id]);
            }),
            catchError((err: unknown) => {
              const errorHttp = leerErrorHttp(err);
              if (errorHttp.status === 401) {
                this.authStore.redirigirPorNoAutorizado();
                return EMPTY;
              }
              if (errorHttp.status === 404) {
                this._envio.set({
                  tipo: 'error',
                  mensaje:
                    'El semestre elegido no se encuentra disponible. Actualiza la lista e intenta nuevamente.',
                  permiteRecargarSemestres: true,
                });
                return EMPTY;
              }
              if (errorHttp.status === 409) {
                this._envio.set({
                  tipo: 'error',
                  mensaje:
                    errorHttp.message ??
                    'El código de materia tiene otro nombre registrado o la designación ya está asignada.',
                  permiteRecargarSemestres: false,
                });
                return EMPTY;
              }
              this._envio.set({
                tipo: 'error',
                mensaje:
                  errorHttp.message ??
                  'No se pudo registrar el paralelo en este momento. Conservamos los datos ingresados para que puedas reintentar.',
                permiteRecargarSemestres: false,
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  cargarSemestres(): void {
    this._envio.set({ tipo: 'inactivo' });
    this.cargarSemestres$.next();
  }

  registrar(payload: AltaParalelo): void {
    this.enviarParalelo$.next(payload);
  }

  limpiarErrorEnvio(): void {
    if (this._envio().tipo === 'error') {
      this._envio.set({ tipo: 'inactivo' });
    }
  }
}
