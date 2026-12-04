import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
  RouterOutlet,
} from '@angular/router';
import { filter } from 'rxjs';
import { AuthSessionStore } from '../../core/auth/auth-session.store';
import { EstadoConsultaComponent } from '../../shared/ui/estado-consulta/estado-consulta.component';

@Component({
  selector: 'app-docente-layout',
  imports: [RouterLink, RouterOutlet, EstadoConsultaComponent],
  templateUrl: './docente-layout.component.html',
  styleUrl: './docente-layout.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DocenteLayoutComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly authStore = inject(AuthSessionStore);

  private readonly contenidoPrincipal =
    viewChild<ElementRef<HTMLElement>>('contenidoPrincipal');

  protected readonly mostrarVolverLista = signal<boolean>(false);

  ngOnInit(): void {
    this.actualizarContextoRuta();

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.actualizarContextoRuta();
      });
  }

  protected actualizarContextoRuta(): void {
    this.mostrarVolverLista.set(this.leerIndicadorDetalle());
  }

  protected saltarAlContenido(event: Event): void {
    event.preventDefault();
    this.contenidoPrincipal()?.nativeElement.focus();
  }

  protected cerrarSesion(): void {
    this.authStore.cerrarSesion();
  }

  private leerIndicadorDetalle(): boolean {
    let actual: ActivatedRoute | null = this.route;
    while (actual?.firstChild) {
      actual = actual.firstChild;
    }
    const dato = actual?.snapshot?.data?.['mostrarVolverLista'];
    if (typeof dato === 'boolean') {
      return dato;
    }
    return /^\/paralelos\/[^/?#]+/.test(this.router.url);
  }
}
