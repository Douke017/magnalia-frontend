import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, filter, switchMap, takeUntil, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { SectionSummary } from './section-summary.model';
import { SectionsApiService } from './sections-api.service';

export type MySectionsState =
  | { readonly type: 'loading' }
  | { readonly type: 'empty' }
  | { readonly type: 'error' }
  | {
      readonly type: 'loaded';
      readonly sections: readonly SectionSummary[];
    };

@Injectable()
export class MySectionsStore {
  private readonly api = inject(SectionsApiService);
  private readonly authStore = inject(AuthSessionStore);

  private readonly reload$ = new Subject<void>();
  private readonly logout$ = toObservable(this.authStore.hideAcademicContent).pipe(filter(Boolean));
  private readonly _state = signal<MySectionsState>({ type: 'loading' });

  readonly state = this._state.asReadonly();
  readonly totalSections = computed(() => {
    const current = this._state();
    return current.type === 'loaded' ? current.sections.length : 0;
  });

  constructor() {
    this.reload$
      .pipe(
        switchMap(() => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }

          this._state.set({ type: 'loading' });
          return this.api.listSections().pipe(
            takeUntil(this.logout$),
            tap((list) => {
              this._state.set(
                list.length === 0
                  ? { type: 'empty' }
                  : { type: 'loaded', sections: list },
              );
            }),
            catchError((err: unknown) => {
              if (err instanceof HttpErrorResponse && err.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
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

  load(): void {
    this.reload$.next();
  }
}
