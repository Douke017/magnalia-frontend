import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, filter, switchMap, takeUntil, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { SectionSummary } from './section-summary.model';
import { SectionsApiService } from './sections-api.service';

export type SectionDetailState =
  | { readonly type: 'loading' }
  | { readonly type: 'invalid' }
  | { readonly type: 'not-found' }
  | { readonly type: 'error' }
  | { readonly type: 'loaded'; readonly section: SectionSummary };

@Injectable()
export class SectionDetailStore {
  private readonly api = inject(SectionsApiService);
  private readonly authStore = inject(AuthSessionStore);

  private readonly request$ = new Subject<string>();
  private readonly logout$ = toObservable(this.authStore.hideAcademicContent).pipe(filter(Boolean));
  private readonly _state = signal<SectionDetailState>({ type: 'loading' });
  private lastId = '';

  readonly state = this._state.asReadonly();

  constructor() {
    this.request$
      .pipe(
        switchMap((rawId) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }

          const trimmedId = rawId.trim();
          this.lastId = trimmedId;
          if (!trimmedId) {
            this._state.set({ type: 'invalid' });
            return EMPTY;
          }

          this._state.set({ type: 'loading' });
          return this.api.getSection(trimmedId).pipe(
            takeUntil(this.logout$),
            tap((detail) => {
              this._state.set({ type: 'loaded', section: detail });
            }),
            catchError((err: unknown) => {
              if (err instanceof HttpErrorResponse) {
                if (err.status === 401) {
                  this.authStore.redirectOnUnauthorized();
                  return EMPTY;
                }
                if (err.status === 400) {
                  this._state.set({ type: 'invalid' });
                  return EMPTY;
                }
                if (err.status === 404) {
                  this._state.set({ type: 'not-found' });
                  return EMPTY;
                }
              }
              this._state.set({ type: 'error' });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  load(id: string): void {
    this.request$.next(id);
  }

  retry(): void {
    this.request$.next(this.lastId);
  }
}
