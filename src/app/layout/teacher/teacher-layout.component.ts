import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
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

import { NotificationStore } from '../../core/notifications/notification.store';
import { NotificationOutletComponent } from '../notifications/notification-outlet.component';
import { ExamActivityService } from '../../features/exams/data-access/exam-activity.service';

interface HeaderNavItem {
  readonly id: string;
  readonly label: string;
  readonly link: readonly string[];
  readonly active: boolean;
  readonly testId?: string;
}

@Component({
  selector: 'app-teacher-layout',
  imports: [RouterLink, RouterOutlet, QueryStateComponent, NotificationOutletComponent],
  providers: [NotificationStore, ExamActivityService],
  templateUrl: './teacher-layout.component.html',
  styleUrl: './teacher-layout.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class TeacherLayoutComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly authStore = inject(AuthSessionStore);

  private readonly mainContent =
    viewChild<ElementRef<HTMLElement>>('mainContent');

  protected readonly showBackToList = signal<boolean>(false);
  protected readonly currentPath = signal<string>('/paralelos');
  protected readonly mobileMenuOpen = signal<boolean>(false);

  protected readonly navItems = computed<readonly HeaderNavItem[]>(() => {
    const cleanPath = this.currentPath().split(/[?#]/)[0] || '/paralelos';
    const isDetail = this.showBackToList();
    const isNew = cleanPath === '/paralelos/nuevo';
    const match = cleanPath.match(
      /^\/paralelos\/([^/]+)(?:\/examenes(?:\/([^/]+)(?:\/cuadernillos\/([^/]+))?)?)?/,
    );
    const sectionId = !isNew && match?.[1] ? decodeURIComponent(match[1]) : null;
    const examId = match?.[2] ? decodeURIComponent(match[2]) : null;
    const bookletId = match?.[3] ? decodeURIComponent(match[3]) : null;
    const onExamsList = Boolean(
      sectionId && !examId && /^\/paralelos\/[^/]+\/examenes\/?$/.test(cleanPath),
    );

    const items: HeaderNavItem[] = [
      {
        id: 'sections',
        label: 'Mis paralelos',
        link: ['/paralelos'],
        active: !isDetail && !isNew,
        testId: isDetail ? 'btn-back' : undefined,
      },
    ];

    if (!sectionId) {
      items.push({
        id: 'new-section',
        label: 'Nuevo paralelo',
        link: ['/paralelos', 'nuevo'],
        active: isNew,
      });
      return items;
    }

    items.push({
      id: 'section-detail',
      label: 'Paralelo',
      link: ['/paralelos', sectionId],
      active: !onExamsList && !examId,
    });

    items.push({
      id: 'exams',
      label: 'Exámenes',
      link: ['/paralelos', sectionId, 'examenes'],
      active: onExamsList,
    });

    if (examId) {
      items.push({
        id: 'exam-detail',
        label: 'Examen',
        link: ['/paralelos', sectionId, 'examenes', examId],
        active: !bookletId,
      });
    }

    if (examId && bookletId) {
      items.push({
        id: 'booklet',
        label: 'Cuadernillo',
        link: ['/paralelos', sectionId, 'examenes', examId, 'cuadernillos', bookletId],
        active: true,
      });
    }

    return items;
  });

  protected readonly currentSectionLabel = computed(
    () => this.navItems().find((item) => item.active)?.label ?? 'Mis paralelos',
  );

  ngOnInit(): void {
    this.refreshContextRoute();

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.mobileMenuOpen.set(false);
        this.refreshContextRoute();
      });
  }

  protected onEscape(): void {
    if (this.mobileMenuOpen()) {
      this.mobileMenuOpen.set(false);
    }
  }

  protected refreshContextRoute(): void {
    this.currentPath.set(this.router.url || '/paralelos');
    this.showBackToList.set(this.readDetailFlag());
  }

  protected toggleMobileMenu(): void {
    this.mobileMenuOpen.update((open) => !open);
  }

  protected closeMobileMenu(): void {
    this.mobileMenuOpen.set(false);
  }

  protected skipToContent(event: Event): void {
    event.preventDefault();
    this.mainContent()?.nativeElement.focus();
  }

  protected logout(): void {
    this.mobileMenuOpen.set(false);
    this.authStore.logout();
  }

  private readDetailFlag(): boolean {
    let current: ActivatedRoute | null = this.route;
    while (current?.firstChild) {
      current = current.firstChild;
    }
    const value =
      current?.snapshot?.data?.['showBackToList'] ??
      current?.snapshot?.data?.['mostrarVolverLista'];
    if (typeof value === 'boolean') {
      return value;
    }
    return /^\/paralelos\/[^/?#]+/.test(this.router.url);
  }
}
