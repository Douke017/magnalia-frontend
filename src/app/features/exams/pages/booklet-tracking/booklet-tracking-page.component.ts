import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { SectionNavigationDirective } from '../../../../shared/ui/section-navigation/section-navigation.directive';
import { BookletTrackingStore } from '../../data-access/booklet-tracking.store';
import { BOOKLET_STATUS_DISPLAY, type ReceivedPage } from '../../data-access/exams-contract.types';
import { ReviewObservationsPanelComponent } from '../../ui/review-observations-panel/review-observations-panel.component';
import { ExamStatementDialogComponent } from '../../ui/exam-statement-dialog.component';
import { TranscriptionPanelComponent } from '../../ui/transcription-panel/transcription-panel.component';

interface PageView {
  readonly number: number;
  readonly typeLabel: string;
  readonly stateType: 'idle' | 'loading' | 'ready' | 'error';
  readonly url: string | null;
  readonly errorMessage: string | null;
}

@Component({
  selector: 'app-booklet-tracking-page',
  imports: [
    RouterLink,
    QueryStateComponent,
    TranscriptionPanelComponent,
    ReviewObservationsPanelComponent,
    ExamStatementDialogComponent,
    SectionNavigationDirective,
  ],
  providers: [BookletTrackingStore],
  templateUrl: './booklet-tracking-page.component.html',
  styleUrl: './booklet-tracking-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookletTrackingPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly originals = viewChildren<ElementRef<HTMLElement>>('originalPage');
  private readonly openPages = signal<ReadonlySet<number>>(new Set());
  private pageReturnFocus: HTMLElement | null = null;
  private statementReturnFocus: HTMLElement | null = null;
  protected readonly canReturnFromOriginal = signal(false);
  protected readonly store = inject(BookletTrackingStore);

  protected readonly sectionId = signal('');
  protected readonly examId = signal('');
  protected readonly activePage = signal<number | null>(null);

  protected readonly compilationFailure = computed(() => {
    const detail = this.store.detail();
    return (
      detail.type === 'loaded' &&
      detail.booklet.estado === 'FALLIDO' &&
      detail.booklet.incidencia.some((item) => item.codigo === 'COMPILACION_FALLIDA')
    );
  });

  protected readonly sections = computed(() => {
    const detail = this.store.detail();
    if (detail.type !== 'loaded') return [];
    const booklet = detail.booklet;
    return [
      {
        id: 'cuadernillo-transcripcion',
        label: 'Transcripción',
        visible: booklet.transcripcion.length > 0,
      },
      {
        id: 'cuadernillo-observaciones',
        label: 'Observaciones',
        visible:
          !!booklet.observaciones.length ||
          booklet.estado === 'GENERANDO_PDF' ||
          booklet.estado === 'LISTO' ||
          this.compilationFailure(),
      },
      {
        id: 'title-pages-received',
        label: 'Páginas originales',
        visible: booklet.paginas.length > 0,
      },
    ].filter(({ visible }) => visible);
  });

  protected readonly sectionIds = computed(() => this.sections().map(({ id }) => id));

  protected readonly linkExam = computed(() => [
    '/paralelos',
    this.sectionId(),
    'examenes',
    this.examId(),
  ]);

  protected readonly statusMetadata = computed(() => {
    const state = this.store.detail();
    if (state.type !== 'loaded') {
      return null;
    }
    return BOOKLET_STATUS_DISPLAY[state.booklet.estado];
  });

  protected readonly pageViews = computed<readonly PageView[]>(() => {
    const state = this.store.detail();
    if (state.type !== 'loaded') {
      return [];
    }
    const previews = this.store.pagesPreview();
    const openPages = this.openPages();
    return [...state.booklet.paginas]
      .sort((a, b) => a.numero - b.numero)
      .map((page: ReceivedPage) => {
        const preview = previews[page.numero];
        return {
          number: page.numero,
          typeLabel: page.tipo === 'image/png' ? 'PNG' : 'JPEG',
          stateType: preview?.type ?? 'idle',
          url: preview?.type === 'ready' && openPages.has(page.numero) ? preview.url : null,
          errorMessage: preview?.type === 'error' ? preview.message : null,
        };
      });
  });

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => ({
          sectionId: params.get('id') ?? '',
          examId: params.get('examenId') ?? '',
          bookletId: params.get('cuadernilloId') ?? '',
        })),
        distinctUntilChanged(
          (a, b) =>
            a.sectionId === b.sectionId && a.examId === b.examId && a.bookletId === b.bookletId,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ sectionId, examId, bookletId }) => {
        this.sectionId.set(sectionId);
        this.examId.set(examId);
        this.activePage.set(null);
        this.openPages.set(new Set());
        this.pageReturnFocus = null;
        this.statementReturnFocus = null;
        this.canReturnFromOriginal.set(false);
        this.store.load(sectionId, examId, bookletId);
      });
  }

  protected openStatement(event?: Event): void {
    if (this.store.statement().type === 'loading') return;
    this.statementReturnFocus =
      event?.currentTarget instanceof HTMLElement ? event.currentTarget : this.focusedElement();
    this.store.openStatement();
  }

  protected closeStatement(): void {
    this.store.closeStatement();
    (this.statementReturnFocus?.isConnected
      ? this.statementReturnFocus
      : this.document.getElementById('booklet-view-statement')
    )?.focus({ preventScroll: true });
  }

  private focusedElement(): HTMLElement | null {
    const element = this.document.activeElement;
    return element instanceof HTMLElement && element !== this.document.body ? element : null;
  }

  protected selectPage(number: number, fromContent = false): void {
    const original = this.originals().find(
      ({ nativeElement }) => nativeElement.dataset['pagina'] === String(number),
    )?.nativeElement;
    if (original) {
      if (fromContent) {
        this.pageReturnFocus = this.focusedElement();
        this.canReturnFromOriginal.set(this.pageReturnFocus !== null);
      }
      this.activePage.set(number);
      this.openPages.update((pages) => (pages.has(number) ? pages : new Set([...pages, number])));
      this.store.viewPage(number);
      original.focus({ preventScroll: true });
      original.scrollIntoView?.({ block: 'start' });
    }
  }

  protected togglePhoto(page: PageView): void {
    if (!page.url) {
      this.selectPage(page.number);
      return;
    }
    this.openPages.update((pages) => {
      const next = new Set(pages);
      next.delete(page.number);
      return next;
    });
  }

  protected returnFromOriginal(): void {
    if (!this.pageReturnFocus?.isConnected) return;
    this.pageReturnFocus.focus({ preventScroll: true });
    this.pageReturnFocus.scrollIntoView?.({ block: 'center' });
  }
}
