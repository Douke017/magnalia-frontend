import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AuthApiService } from './auth-api.service';
import { LOGOUT_PENDING_STORAGE } from './logout-pending-storage.token';

export type EstadoSalidaSesion = 'inactiva' | 'cerrando' | 'error';

@Injectable({
  providedIn: 'root',
})
export class AuthSessionStore {
  private readonly authApi = inject(AuthApiService);
  private readonly router = inject(Router);
  private readonly pendingStorage = inject(LOGOUT_PENDING_STORAGE);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _estadoSalida = signal<EstadoSalidaSesion>(
    this.pendingStorage.hasPendingLogout() ? 'error' : 'inactiva',
  );

  readonly estadoSalida = this._estadoSalida.asReadonly();
  readonly cerrandoSesion = computed(() => this._estadoSalida() === 'cerrando');
  readonly errorCierre = computed(() => this._estadoSalida() === 'error');
  readonly ocultarContenidoAcademico = computed(
    () => this._estadoSalida() !== 'inactiva',
  );

  iniciarIngresoGoogle(): void {
    if (
      this.ocultarContenidoAcademico() ||
      this.pendingStorage.hasPendingLogout()
    ) {
      this._estadoSalida.set('error');
      return;
    }

    this.authApi.iniciarIngresoGoogle();
  }

  cerrarSesion(): void {
    if (this._estadoSalida() === 'cerrando') {
      return;
    }

    this.pendingStorage.markPendingLogout();
    this._estadoSalida.set('cerrando');

    this.authApi
      .cerrarSesion()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
      next: (response) => {
        if (response.status === 204) {
          this.pendingStorage.clearPendingLogout();
          void this.router
            .navigate(['/login'], {
              queryParams: { motivo: 'cerrada' },
              replaceUrl: true,
            })
            .finally(() => {
              this._estadoSalida.set('inactiva');
            });
          return;
        }
        this.pendingStorage.markPendingLogout();
        this._estadoSalida.set('error');
      },
      error: (err: unknown) => {
        if (err instanceof HttpErrorResponse && err.status === 401) {
          this.pendingStorage.clearPendingLogout();
          void this.router
            .navigate(['/login'], {
              queryParams: { motivo: 'sesion' },
              replaceUrl: true,
            })
            .finally(() => {
              this._estadoSalida.set('inactiva');
            });
          return;
        }
        this.pendingStorage.markPendingLogout();
        this._estadoSalida.set('error');
      },
    });
  }

  redirigirPorNoAutorizado(): void {
    this.pendingStorage.clearPendingLogout();
    this._estadoSalida.set('inactiva');
    void this.router.navigate(['/login'], {
      queryParams: { motivo: 'sesion' },
      replaceUrl: true,
    });
  }
}
