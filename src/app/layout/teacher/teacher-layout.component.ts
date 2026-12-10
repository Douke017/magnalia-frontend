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
import { QueryStateComponent } from '../../shared/ui/query-state/query-state.component';

@Component({
  selector: 'app-teacher-layout',
  imports: [RouterLink, RouterOutlet, QueryStateComponent],
  templateUrl: './teacher-layout.component.html',
  styleUrl: './teacher-layout.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeacherLayoutComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly authStore = inject(AuthSessionStore);

  private readonly mainContent =
    viewChild<ElementRef<HTMLElement>>('mainContent');

  protected readonly showBackToList = signal<boolean>(false);

  ngOnInit(): void {
    this.refreshContextRoute();

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.refreshContextRoute();
      });
  }

  protected refreshContextRoute(): void {
    this.showBackToList.set(this.readDetailFlag());
  }

  protected skipToContent(event: Event): void {
    event.preventDefault();
    this.mainContent()?.nativeElement.focus();
  }

  protected logout(): void {
    this.authStore.logout();
  }

  private readDetailFlag(): boolean {
    let current: ActivatedRoute | null = this.route;
    while (current?.firstChild) {
      current = current.firstChild;
    }
    const value = current?.snapshot?.data?.['mostrarVolverLista'];
    if (typeof value === 'boolean') {
      return value;
    }
    return /^\/paralelos\/[^/?#]+/.test(this.router.url);
  }
}
