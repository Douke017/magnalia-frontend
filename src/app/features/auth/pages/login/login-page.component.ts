import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { AuthSessionStore } from '../../../../core/auth/auth-session.store';

@Component({
  selector: 'app-login-page',
  templateUrl: './login-page.component.html',
  styleUrl: './login-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPageComponent {
  protected readonly authStore = inject(AuthSessionStore);
  private readonly route = inject(ActivatedRoute);

  private readonly reason = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('motivo'))),
    { initialValue: null },
  );

  protected readonly notice = computed(() => {
    const reason = this.reason();
    if (reason === 'cerrada') {
      return 'Tu sesión docente se cerró correctamente.';
    }
    if (reason === 'sesion') {
      return 'Inicia sesión con tu cuenta universitaria para continuar.';
    }
    return null;
  });

  protected signIn(): void {
    this.authStore.startGoogleSignIn();
  }

  protected retryLogout(): void {
    this.authStore.logout();
  }
}
