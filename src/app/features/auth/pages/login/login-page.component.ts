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

  private readonly motivo = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('motivo'))),
    { initialValue: null },
  );

  protected readonly aviso = computed(() => {
    const motivo = this.motivo();
    if (motivo === 'cerrada') {
      return 'Tu sesión docente se cerró correctamente.';
    }
    if (motivo === 'sesion') {
      return 'Inicia sesión con tu cuenta universitaria para continuar.';
    }
    return null;
  });

  protected ingresar(): void {
    this.authStore.iniciarIngresoGoogle();
  }

  protected reintentarCierre(): void {
    this.authStore.cerrarSesion();
  }
}
