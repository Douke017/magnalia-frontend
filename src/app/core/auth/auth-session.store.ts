import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AuthApiService } from './auth-api.service';
import { captureSessionTokenFromHash, clearBearerSessionToken } from '../config/api-url';
import { LOGOUT_PENDING_STORAGE } from './logout-pending-storage.token';

export type LogoutState = 'idle' | 'logging-out' | 'error';

@Injectable({
  providedIn: 'root',
})
export class AuthSessionStore {
  private readonly authApi = inject(AuthApiService);
  private readonly router = inject(Router);
  private readonly pendingStorage = inject(LOGOUT_PENDING_STORAGE);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _logoutState = signal<LogoutState>(
    !captureSessionTokenFromHash() && this.pendingStorage.hasPendingLogout() ? 'error' : 'idle',
  );

  readonly logoutState = this._logoutState.asReadonly();
  readonly loggingOut = computed(() => this._logoutState() === 'logging-out');
  readonly logoutFailed = computed(() => this._logoutState() === 'error');
  readonly hideAcademicContent = computed(
    () => this._logoutState() !== 'idle',
  );

  startGoogleSignIn(): void {
    if (
      this.hideAcademicContent() ||
      this.pendingStorage.hasPendingLogout()
    ) {
      this._logoutState.set('error');
      return;
    }

    this.authApi.startGoogleSignIn();
  }

  logout(): void {
    if (this._logoutState() === 'logging-out') {
      return;
    }

    this.pendingStorage.markPendingLogout();
    this._logoutState.set('logging-out');

    this.authApi
      .logout()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
      next: (response) => {
        if (response.status === 204) {
          this.pendingStorage.clearPendingLogout();
          clearBearerSessionToken();
          void this.router
            .navigate(['/login'], {
              queryParams: { motivo: 'cerrada' },
              replaceUrl: true,
            })
            .finally(() => {
              this._logoutState.set('idle');
            });
          return;
        }
        this.pendingStorage.markPendingLogout();
        this._logoutState.set('error');
      },
      error: (err: unknown) => {
        if (err instanceof HttpErrorResponse && err.status === 401) {
          this.pendingStorage.clearPendingLogout();
          clearBearerSessionToken();
          void this.router
            .navigate(['/login'], {
              queryParams: { motivo: 'sesion' },
              replaceUrl: true,
            })
            .finally(() => {
              this._logoutState.set('idle');
            });
          return;
        }
        this.pendingStorage.markPendingLogout();
        this._logoutState.set('error');
      },
    });
  }

  redirectOnUnauthorized(): void {
    this.pendingStorage.clearPendingLogout();
    clearBearerSessionToken();
    this._logoutState.set('idle');
    void this.router.navigate(['/login'], {
      queryParams: { motivo: 'sesion' },
      replaceUrl: true,
    });
  }
}
