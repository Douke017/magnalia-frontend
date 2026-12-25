import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { EMPTY, Subject, catchError, exhaustMap, filter, switchMap, takeUntil, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type {
  AltaParalelo as CreateSection,
  SemestreFase1 as Phase1Semester,
} from '../../../core/contracts/openapi.generated';
import { readHttpError } from '../../../core/http/http-error.util';
import { SectionsApiService } from './sections-api.service';

export type SemesterListState =
  | { readonly type: 'loading' }
  | { readonly type: 'empty' }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'loaded'; readonly semesters: readonly Phase1Semester[] };

export type SectionSubmissionState =
  | { readonly type: 'idle' }
  | { readonly type: 'submitting' }
  | {
      readonly type: 'error';
      readonly message: string;
      readonly canReloadSemesters: boolean;
    };

@Injectable()
export class NewSectionStore {
  private readonly api = inject(SectionsApiService);
  private readonly authStore = inject(AuthSessionStore);
  private readonly router = inject(Router);

  private readonly loadSemesters$ = new Subject<void>();
  private readonly submitSection$ = new Subject<CreateSection>();
  private readonly logout$ = toObservable(this.authStore.hideAcademicContent).pipe(filter(Boolean));

  private readonly _semesters = signal<SemesterListState>({ type: 'loading' });
  private readonly _submission = signal<SectionSubmissionState>({ type: 'idle' });

  readonly semesters = this._semesters.asReadonly();
  readonly submission = this._submission.asReadonly();

  constructor() {
    this.loadSemesters$
      .pipe(
        switchMap(() => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._semesters.set({ type: 'loading' });
          return this.api.listSemesters().pipe(
            takeUntil(this.logout$),
            tap((list) => {
              if (list.length === 0) {
                this._semesters.set({ type: 'empty' });
                return;
              }
              this._semesters.set({ type: 'loaded', semesters: list });
            }),
            catchError((err: unknown) => {
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              this._semesters.set({
                type: 'error',
                message:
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

    this.submitSection$
      .pipe(
        exhaustMap((payload) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._submission.set({ type: 'submitting' });
          return this.api.createSection(payload).pipe(
            takeUntil(this.logout$),
            tap((section) => {
              this._submission.set({ type: 'idle' });
              if (this.authStore.hideAcademicContent()) {
                return;
              }
              void this.router.navigate(['/paralelos', section.id]);
            }),
            catchError((err: unknown) => {
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              if (errorHttp.status === 404) {
                this._submission.set({
                  type: 'error',
                  message:
                    'El semestre elegido no se encuentra disponible. Actualiza la lista e intenta nuevamente.',
                  canReloadSemesters: true,
                });
                return EMPTY;
              }
              if (errorHttp.status === 409) {
                this._submission.set({
                  type: 'error',
                  message:
                    errorHttp.message ??
                    'El código de materia tiene otro nombre registrado o la designación ya está asignada.',
                  canReloadSemesters: false,
                });
                return EMPTY;
              }
              this._submission.set({
                type: 'error',
                message:
                  errorHttp.message ??
                  'No se pudo registrar el paralelo en este momento. Conservamos los datos ingresados para que puedas reintentar.',
                canReloadSemesters: false,
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  loadSemesters(): void {
    this._submission.set({ type: 'idle' });
    this.loadSemesters$.next();
  }

  register(payload: CreateSection): void {
    this.submitSection$.next(payload);
  }

  clearSubmissionError(): void {
    if (this._submission().type === 'error') {
      this._submission.set({ type: 'idle' });
    }
  }
}
