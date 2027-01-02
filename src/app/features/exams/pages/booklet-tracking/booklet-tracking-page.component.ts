import { NgTemplateOutlet } from '@angular/common';
import { ScoreSummaryComponent } from '../../ui/result-assessment-panel/score-summary.component';
import { ReadingEditorComponent } from '../../ui/reading-editor/reading-editor.component';
import type { CorreccionLectura } from '../../../../core/contracts/openapi.generated';
import { DockTabsDirective } from '../../../../shared/ui/dock-tabs.directive';
import { NavIconComponent } from '../../../../shared/ui/nav-icon.component';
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
  formatProvisionalScore,
  formatProcessingIssue,
  type Phase1BookletDetail,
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
  readonly url: string | null;
  readonly errorMessage: string | null;
}

@Component({
  selector: 'app-booklet-tracking-page',
  host: { '(window:resize)': 'resize()' },
  imports: [
    NgTemplateOutlet,
    ScoreSummaryComponent,
    ReadingEditorComponent,
    NavIconComponent,
    DockTabsDirective,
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
  private readonly transcription = viewChild(TranscriptionPanelComponent);
  private pageReturnFocus: HTMLElement | null = null;
  private readonly previewReportButton = viewChild<ElementRef<HTMLButtonElement>>('previewReportButton');
  private statementReturnFocus: HTMLElement | null = null;

  protected readonly store = inject(BookletTrackingStore);
  protected readonly formatPoints = formatPoints;
  protected readonly formatProvisionalScore = formatProvisionalScore;
  protected readonly formatProcessingIssue = formatProcessingIssue;

  protected readonly sectionId = signal('');
  protected readonly examId = signal('');
  protected readonly selectedTab = signal<BookletTabId | null>(null);
  protected readonly activePage = signal<number | null>(null);
  protected readonly originalObservation = signal<Phase1Observation | null>(null);
  protected readonly inspectedStep = signal<TranscribedStep | null>(null);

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

  protected readonly exerciseLabels = computed(() => {
    const detail = this.store.detail();
    if (detail.type !== 'loaded') return new Map<string, string>();
    const booklet = detail.booklet;
    return new Map([
      ...(booklet.referenciaComparada?.ejercicios ?? []),
      ...(booklet.valoracionPorResultado?.items ?? []),
    ].map(item => [item.ejercicioId, item.ejercicio] as const));
  });

  protected readonly activeEvidenceStep = computed(
    () => this.inspectedStep() ?? this.originalObservationStep(),
  );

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
        label: 'Puntaje',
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
        label: 'Hojas',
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

  protected readonly pageNumbers = computed(() => this.pageViews().map(({ number }) => number));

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
    return [...state.booklet.paginas]
      .sort((a, b) => a.numero - b.numero)
      .map((page: ReceivedPage) => {
        const preview = previews[page.numero];
        return {
          number: page.numero,
          typeLabel: page.tipo === 'image/png' ? 'PNG' : 'JPEG',
          url: preview?.type === 'ready' ? preview.url : null,
          errorMessage: preview?.type === 'error' ? preview.message : null,
        };
      });
  });

  protected readonly editing = signal<{
    step: TranscribedStep | null;
    exerciseId: string | null;
    booklet: Phase1BookletDetail;
  } | null>(null);

  protected editStep(step: TranscribedStep, booklet: Phase1BookletDetail): void {
    if (!step.pasoId || !this.canCorrect(booklet)) return;
    this.store.readingError.set('');
    this.editing.set({ step, exerciseId: step.ejercicioId ?? null, booklet });
  }

  protected canCorrect(booklet: Phase1BookletDetail): boolean {
    return (
      booklet.puedeCorregir === true &&
      booklet.estado === 'LISTO' &&
      !!booklet.valoracionPorResultado &&
      !this.referenceUpdatedAfterEvaluation()
    );
  }

  protected gradeExercise(exerciseId: string, booklet: Phase1BookletDetail): void {
    if (
      !this.canCorrect(booklet) ||
      !booklet.valoracionPorResultado?.items.some(
        (item) => item.ejercicioId === exerciseId && item.puntajeMaximo !== null,
      )
    )
      return;
    this.store.readingError.set('');
    this.editing.set({ step: null, exerciseId, booklet });
  }

  protected saveReading(change: CorreccionLectura): void {
    this.store.correctReading(change, () => this.editing.set(null));
  }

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
        this.editing.set(null);
        this.sectionId.set(sectionId);
        this.examId.set(examId);
        this.selectedTab.set(null);
        this.activePage.set(null);
        this.pageReturnFocus = null;
        this.fragmentReturn.set(null);
        this.statementReturnFocus = null;
        this.originalObservation.set(null);
        this.inspectedStep.set(null);
        this.store.load(sectionId, examId, bookletId);
      });
  }

  protected selectTab(tab: BookletTabId): void {
    this.fragmentReturn.set(null);
    this.selectedTab.set(tab);
    this.document
      .getElementById('tab-booklet-' + tab)
      ?.closest('.booklet-workspace')
      ?.scrollIntoView?.({ block: 'start' });
  }

  protected onTabKeydown(event: KeyboardEvent): void {
    const compact = this.isCompactViewport();
    const visibleTabs = this.tabs().filter((tab) => compact || !tab.mobileOnly);
    if (visibleTabs.length === 0) return;

    const currentIndex = visibleTabs.findIndex((tab) => tab.id === this.activeTab());
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;

    let nextIndex = -1;
    if (event.key === 'ArrowRight' || (window.innerWidth >= 1024 && event.key === 'ArrowDown')) {
      nextIndex = (baseIndex + 1) % visibleTabs.length;
    } else if (
      event.key === 'ArrowLeft' ||
      (window.innerWidth >= 1024 && event.key === 'ArrowUp')
    ) {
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
      event?.currentTarget instanceof HTMLElement ? event.currentTarget : this.focusedElement();
    this.store.openStatement();
  }

  protected closeReport(): void {
    this.store.closeReport();
    afterNextRender(
      () => this.previewReportButton()?.nativeElement.focus({ preventScroll: true }),
      { injector: this.injector },
    );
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

  protected readonly compactViewport = signal(this.isCompactViewport());
  resize(): void {
    this.compactViewport.set(this.isCompactViewport());
    if (!this.compactViewport() && this.selectedTab() === 'paginas' && this.hasPrimaryContent())
      this.selectedTab.set(null);
  }

  private isCompactViewport(): boolean {
    return typeof window !== 'undefined' && window.innerWidth < 1024;
  }

  protected readonly photo = computed(() =>
    this.pageViews().find((p) => p.number === this.activePage()),
  );
  protected readonly fragmentReturn = signal<{
    tab: BookletTabId;
    trigger: HTMLElement | null;
  } | null>(null);

  protected selectPage(number: number, observation: Phase1Observation | null = null): void {
    if (!this.pageNumbers().includes(number)) return;
    this.pageReturnFocus = this.focusedElement();
    this.inspectedStep.set(null);
    this.originalObservation.set(observation);
    this.activePage.set(number);
    this.store.viewPage(number);
  }

  protected openStepEvidence(step: TranscribedStep): void {
    if (!this.pageNumbers().includes(step.pagina)) return;
    this.pageReturnFocus = this.focusedElement();
    this.originalObservation.set(null);
    this.inspectedStep.set(step);
    this.activePage.set(step.pagina);
    this.store.viewPage(step.pagina);
  }

  protected closePhoto(): void {
    const target = this.pageReturnFocus;
    this.activePage.set(null);
    this.originalObservation.set(null);
    this.inspectedStep.set(null);
    this.pageReturnFocus = null;
    afterNextRender(() => target?.isConnected && target.focus({ preventScroll: true }), {
      injector: this.injector,
    });
  }

  protected openReading(): void {
    const origin = { tab: this.activeTab(), trigger: this.focusedElement() };
    this.selectTab('transcripcion');
    this.fragmentReturn.set(origin);
    afterNextRender(
      () =>
        this.document
          .querySelector<HTMLElement>('.fragment-return')
          ?.focus({ preventScroll: true }),
      { injector: this.injector },
    );
  }

  protected focusStep(step: TranscribedStep): void {
    const fromPhoto = this.activePage() !== null;
    if (this.activeTab() !== 'transcripcion') {
      this.fragmentReturn.set({
        tab: this.activeTab(),
        trigger: fromPhoto ? this.pageReturnFocus : this.focusedElement(),
      });
    }
    if (fromPhoto) this.closePhoto();
    this.transcription()?.activateStep(step);
    this.selectedTab.set('transcripcion');
    afterNextRender(() => this.transcription()?.focusStep(step), { injector: this.injector });
  }

  protected returnFromStep(): void {
    const origin = this.fragmentReturn();
    if (!origin) return;
    this.selectedTab.set(origin.tab);
    this.fragmentReturn.set(null);
    afterNextRender(
      () => {
        const target = origin.trigger?.isConnected
          ? origin.trigger
          : this.document.getElementById('tab-booklet-' + origin.tab);
        target?.focus({ preventScroll: true });
        target?.scrollIntoView?.({ block: 'center' });
      },
      { injector: this.injector },
    );
  }
}
