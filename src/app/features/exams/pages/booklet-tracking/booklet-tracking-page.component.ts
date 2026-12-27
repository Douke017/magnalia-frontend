import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { ProcessingProgressComponent } from '../../ui/processing-progress/processing-progress.component';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { BookletTrackingStore } from '../../data-access/booklet-tracking.store';
import {
  BOOKLET_STATUS_DISPLAY,
  formatPoints,
  formatProcessingIssue,
  type Phase1Observation,
  type ReceivedPage,
  type TranscribedStep,
} from '../../data-access/exams-contract.types';
import { ReviewObservationsPanelComponent } from '../../ui/review-observations-panel/review-observations-panel.component';
import { ExamStatementDialogComponent } from '../../ui/exam-statement-dialog.component';
import { TranscriptionPanelComponent } from '../../ui/transcription-panel/transcription-panel.component';
import { ResultAssessmentPanelComponent } from '../../ui/result-assessment-panel/result-assessment-panel.component';

type BookletTabId = 'estimacion' | 'observaciones' | 'transcripcion' | 'paginas';

interface BookletTabItem {
  readonly id: BookletTabId;
  readonly label: string;
  readonly badge: number | null;
  readonly mobileOnly: boolean;
}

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
    ProcessingProgressComponent,
    RouterLink,
    QueryStateComponent,
    TranscriptionPanelComponent,
    ResultAssessmentPanelComponent,
    ReviewObservationsPanelComponent,
    ExamStatementDialogComponent,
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
  private readonly injector = inject(Injector);
  private readonly originals = viewChildren<ElementRef<HTMLElement>>('originalPage');
  private readonly transcription = viewChild(TranscriptionPanelComponent);
  private readonly openPages = signal<ReadonlySet<number>>(new Set());
  private pageReturnFocus: HTMLElement | null = null;
  private pageReturnTab: BookletTabId | null = null;
  private statementReturnFocus: HTMLElement | null = null;

  protected readonly canReturnFromOriginal = signal(false);
  protected readonly store = inject(BookletTrackingStore);
  protected readonly formatPoints = formatPoints;
  protected readonly formatProcessingIssue = formatProcessingIssue;

  protected readonly sectionId = signal('');
  protected readonly examId = signal('');
  protected readonly selectedTab = signal<BookletTabId | null>(null);
  protected readonly activePage = signal<number | null>(null);
  protected readonly returnToEvidence = signal(false);
  protected readonly originalObservation = signal<Phase1Observation | null>(null);

  protected readonly originalObservationStep = computed(() => {
    const observation = this.originalObservation();
    const detail = this.store.detail();
    if (!observation || detail.type !== 'loaded') return undefined;
    const steps = detail.booklet.transcripcion.filter(
      (step) =>
        step.ejercicio === observation.ejercicio &&
        step.pagina === observation.pagina &&
        step.paso === observation.paso,
    );
    return steps.length === 1 ? steps[0] : undefined;
  });

  protected readonly compilationFailure = computed(() => {
    const detail = this.store.detail();
    return (
      detail.type === 'loaded' &&
      detail.booklet.estado === 'FALLIDO' &&
      detail.booklet.incidencia.some((item) => item.codigo === 'COMPILACION_FALLIDA')
    );
  });

  protected readonly referenceUpdatedAfterEvaluation = computed(() => {
    const detail = this.store.detail();
    const exam = this.store.exam();
    if (detail.type !== 'loaded' || !exam?.referenciaVersion) return false;
    const comparedVersion =
      detail.booklet.referenciaComparada?.referenciaVersion ??
      detail.booklet.valoracionPorResultado?.referenciaVersion ??
      null;
    return comparedVersion !== null && comparedVersion !== exam.referenciaVersion;
  });

  protected readonly hasObservationsPanel = computed(() => {
    const detail = this.store.detail();
    if (detail.type !== 'loaded') return false;
    const booklet = detail.booklet;
    return (
      booklet.observaciones.length > 0 ||
      booklet.estado === 'GENERANDO_PDF' ||
      booklet.estado === 'LISTO' ||
      this.compilationFailure()
    );
  });

  protected readonly hasPrimaryContent = computed(() => {
    const detail = this.store.detail();
    if (detail.type !== 'loaded') return false;
    const booklet = detail.booklet;
    return (
      booklet.valoracionPorResultado != null ||
      booklet.transcripcion.length > 0 ||
      this.hasObservationsPanel()
    );
  });

  protected readonly tabs = computed<readonly BookletTabItem[]>(() => {
    const detail = this.store.detail();
    if (detail.type !== 'loaded') return [];
    const booklet = detail.booklet;
    const list: BookletTabItem[] = [];
    if (booklet.valoracionPorResultado != null) {
      list.push({
        id: 'estimacion',
        label: 'Estimación por resultado',
        badge: null,
        mobileOnly: false,
      });
    }
    if (this.hasObservationsPanel()) {
      list.push({
        id: 'observaciones',
        label: 'Observaciones',
        badge: booklet.observaciones.length || null,
        mobileOnly: false,
      });
    }
    if (booklet.transcripcion.length > 0) {
      list.push({
        id: 'transcripcion',
        label: 'Transcripción',
        badge: null,
        mobileOnly: false,
      });
    }
    if (booklet.paginas.length > 0) {
      list.push({
        id: 'paginas',
        label: 'Páginas originales',
        badge: booklet.paginas.length,
        mobileOnly: list.length > 0,
      });
    }
    return list;
  });

  protected readonly activeTab = computed<BookletTabId>(() => {
    const available = this.tabs();
    const chosen = this.selectedTab();
    if (chosen && available.some((tab) => tab.id === chosen)) {
      return chosen;
    }
    return available[0]?.id ?? 'paginas';
  });

  protected readonly pageNumbers = computed(() =>
    this.pageViews().map(({ number }) => number),
  );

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
          url:
            preview?.type === 'ready' && openPages.has(page.numero)
              ? preview.url
              : null,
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
            a.sectionId === b.sectionId &&
            a.examId === b.examId &&
            a.bookletId === b.bookletId,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ sectionId, examId, bookletId }) => {
        this.sectionId.set(sectionId);
        this.examId.set(examId);
        this.selectedTab.set(null);
        this.activePage.set(null);
        this.openPages.set(new Set());
        this.pageReturnFocus = null;
        this.pageReturnTab = null;
        this.statementReturnFocus = null;
        this.canReturnFromOriginal.set(false);
        this.returnToEvidence.set(false);
        this.originalObservation.set(null);
        this.store.load(sectionId, examId, bookletId);
      });
  }

  protected selectTab(tab: BookletTabId): void {
    this.selectedTab.set(tab);
  }

  protected onTabKeydown(event: KeyboardEvent): void {
    const compact = this.isCompactViewport();
    const visibleTabs = this.tabs().filter((tab) => compact || !tab.mobileOnly);
    if (visibleTabs.length === 0) return;

    const currentIndex = visibleTabs.findIndex((tab) => tab.id === this.activeTab());
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;

    let nextIndex = -1;
    if (event.key === 'ArrowRight') {
      nextIndex = (baseIndex + 1) % visibleTabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (baseIndex - 1 + visibleTabs.length) % visibleTabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = visibleTabs.length - 1;
    }
    if (nextIndex === -1) return;

    event.preventDefault();
    const nextTab = visibleTabs[nextIndex]!;
    this.selectTab(nextTab.id);
    this.document.getElementById(`tab-booklet-${nextTab.id}`)?.focus();
  }

  protected openStatement(event?: Event): void {
    if (this.store.statement().type === 'loading') return;
    this.statementReturnFocus =
      event?.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : this.focusedElement();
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
    return element instanceof HTMLElement && element !== this.document.body
      ? element
      : null;
  }

  private isCompactViewport(): boolean {
    return typeof window !== 'undefined' && window.innerWidth < 1024;
  }

  protected selectPage(
    number: number,
    fromContent = false,
    fromEvidence = false,
  ): void {
    const hasOriginal = this.originals().some(
      ({ nativeElement }) => nativeElement.dataset['pagina'] === String(number),
    );
    if (!hasOriginal) return;

    this.originalObservation.set(null);
    if (fromContent) {
      this.pageReturnFocus = this.focusedElement();
      this.pageReturnTab = this.activeTab();
      this.canReturnFromOriginal.set(this.pageReturnFocus !== null);
      this.returnToEvidence.set(fromEvidence);
      if (this.isCompactViewport()) {
        this.selectedTab.set('paginas');
      }
    }
    this.activePage.set(number);
    this.openPages.update((pages) =>
      pages.has(number) ? pages : new Set([...pages, number]),
    );
    this.store.viewPage(number);
    afterNextRender(
      () => {
        const target = this.originals().find(
          ({ nativeElement }) => nativeElement.dataset['pagina'] === String(number),
        )?.nativeElement;
        target?.focus({ preventScroll: true });
        target?.scrollIntoView?.({ block: 'start' });
      },
      { injector: this.injector },
    );
  }

  protected focusStep(step: TranscribedStep): void {
    this.selectedTab.set('transcripcion');
    afterNextRender(
      () => {
        this.transcription()?.focusStep(step);
      },
      { injector: this.injector },
    );
  }

  protected openObservation(observation: Phase1Observation): void {
    this.selectPage(observation.pagina, true, true);
    if (this.activePage() === observation.pagina) {
      this.originalObservation.set(observation);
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
    const target = this.pageReturnFocus;
    if (this.pageReturnTab && this.pageReturnTab !== 'paginas') {
      this.selectedTab.set(this.pageReturnTab);
    }
    if (!target) return;
    afterNextRender(
      () => {
        if (!target.isConnected) return;
        target.focus({ preventScroll: true });
        target.scrollIntoView?.({ block: 'center' });
      },
      { injector: this.injector },
    );
  }
}
