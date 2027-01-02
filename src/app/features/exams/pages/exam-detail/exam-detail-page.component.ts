import { DockTabsDirective } from '../../../../shared/ui/dock-tabs.directive';
import { NavIconComponent } from '../../../../shared/ui/nav-icon.component';
import { RemoveActionComponent } from '../../../../shared/ui/remove-action.component';
import type { Observable } from 'rxjs';
import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  OnInit,
  Injector,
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
import {
  type BookletUploadPayload,
  BOOKLET_STATUS_DISPLAY,
  formatPoints,
  formatProcessingIssue,
  REFERENCE_STATUS_DISPLAY,
} from '../../data-access/exams-contract.types';
import { ExamDetailStore } from '../../data-access/exam-detail.store';
import { ReferencePanelComponent } from '../../ui/reference-panel/reference-panel.component';
import { ExamStatementDialogComponent } from '../../ui/exam-statement-dialog.component';
import {
  BookletCapturePanelComponent,
  type LocalProgress,
} from '../../ui/booklet-capture-panel/booklet-capture-panel.component';

type ExamDetailTab = 'referencia' | 'captura' | 'cuadernillos';

interface BookletListItem {
  readonly updatedAt: string;
  readonly remove: (() => Observable<void>) | null;
  readonly id: string;
  readonly studentName: string;
  readonly studentEmail: string;
  readonly statusLabel: string;
  readonly statusTone: 'progress' | 'ok' | 'warning' | 'error';
  readonly link: readonly string[];
}

@Component({
  selector: 'app-exam-detail-page',
  imports: [
    RemoveActionComponent,
    NavIconComponent,
    DockTabsDirective,
    ProcessingProgressComponent,
    RouterLink,
    QueryStateComponent,
    BookletCapturePanelComponent,
    ReferencePanelComponent,
    ExamStatementDialogComponent,
  ],
  providers: [ExamDetailStore],
  templateUrl: './exam-detail-page.component.html',
  styleUrl: './exam-detail-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExamDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ExamDetailStore);
  protected readonly formatProcessingIssue = formatProcessingIssue;
  private readonly statementButton = viewChild<ElementRef<HTMLButtonElement>>('statementButton');

  protected readonly sectionId = signal('');
  protected readonly examId = signal('');
  protected readonly enrollmentId = signal('');
  protected readonly localProgress = signal<LocalProgress | undefined>(undefined);
  protected readonly activeTab = signal<ExamDetailTab>('referencia');

  protected readonly scope = computed(() => ({
    sectionId: this.sectionId(),
    examId: this.examId(),
  }));

  protected readonly linkExams = computed(() => ['/paralelos', this.sectionId(), 'examenes']);

  protected readonly queryExams = computed(() => {
    const id = this.enrollmentId();
    return id ? { inscripcionId: id } : null;
  });

  protected readonly referenceMetadata = computed(() => {
    const state = this.store.exam();
    if (state.type !== 'loaded') {
      return null;
    }
    return REFERENCE_STATUS_DISPLAY[state.exam.estadoReferencia];
  });

  protected readonly scoreableExercises = computed(() => {
    const state = this.store.exam();
    if (state.type !== 'loaded' || state.exam.estadoReferencia !== 'LISTA') {
      return [];
    }
    const parentKeys = new Set(state.exam.referencia.map(({ clavePadre }) => clavePadre));
    return state.exam.referencia.filter((exercise) => !parentKeys.has(exercise.claveEjercicio));
  });

  protected readonly missingWeightsCount = computed(
    () =>
      this.scoreableExercises().filter(
        (exercise) => exercise.criterioResultado?.puntajeMaximo == null,
      ).length,
  );

  protected readonly captureWeightsBlockReason = computed<string | null>(() => {
    const state = this.store.exam();
    if (state.type !== 'loaded') {
      return null;
    }
    if (state.exam.estadoCiclo === 'REABIERTO') {
      return 'Este enunciado fue reabierto únicamente para recalificación general; no admite entregas nuevas.';
    }
    if (state.exam.estadoCiclo === 'CERRADO') {
      return 'Este enunciado está cerrado y no admite entregas nuevas.';
    }
    if (state.exam.estadoReferencia !== 'LISTA') {
      return null;
    }
    const missing = this.missingWeightsCount();
    if (missing > 0) {
      return `Asigna primero el puntaje máximo a ${missing === 1 ? 'el ejercicio pendiente' : `los ${missing} ejercicios pendientes`} en «Solucionario del enunciado» antes de enviar resoluciones a calificar.`;
    }
    const examMax = state.exam.puntajeMaximo;
    const scoreables = this.scoreableExercises();
    if (examMax !== null && scoreables.length > 0) {
      const assignedTotalCents = scoreables.reduce(
        (sum, ex) => sum + Math.round((ex.criterioResultado?.puntajeMaximo ?? 0) * 100),
        0,
      );
      const examMaxCents = Math.round(examMax * 100);
      if (assignedTotalCents !== examMaxCents) {
        return `La suma de ponderaciones (${formatPoints(assignedTotalCents / 100)} pts) debe coincidir con la escala del enunciado (${formatPoints(examMax)} pts) antes de calificar resoluciones.`;
      }
    }
    return null;
  });

  protected readonly enrolledStudentsCount = computed(() => {
    const roster = this.store.roster();
    return roster.type === 'loaded' ? roster.enrollments.length : 0;
  });

  protected readonly pendingBookletsCount = computed(() => {
    const roster = this.store.roster();
    const booklets = this.store.booklets();
    if (roster.type !== 'loaded' || (booklets.type !== 'loaded' && booklets.type !== 'empty')) {
      return 0;
    }
    const receivedIds = new Set(
      booklets.type === 'loaded' ? booklets.booklets.map((item) => item.inscripcionId) : [],
    );
    return roster.enrollments.filter((student) => !receivedIds.has(student.id)).length;
  });

  protected readonly bookletItems = computed<readonly BookletListItem[]>(() => {
    const state = this.store.booklets();
    if (state.type !== 'loaded') {
      return [];
    }
    const pId = this.sectionId();
    const eId = this.examId();
    const map = this.store.enrollmentsById();
    return state.booklets.map((item) => {
      const student = map.get(item.inscripcionId);
      const meta = BOOKLET_STATUS_DISPLAY[item.estado];
      return {
        id: item.id,
        updatedAt:item.actualizadoEn,
        remove: item.puedeEliminar && student ? () => this.store.removeBooklet(item.id,item.actualizadoEn) : null,
        studentName: student?.nombre ?? 'Estudiante inscrito',
        studentEmail: student?.correo ?? '',
        statusLabel: meta.label,
        statusTone: meta.tone,
        link: ['/paralelos', pId, 'examenes', eId, 'cuadernillos', item.id],
      };
    });
  });

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => ({
          sectionId: params.get('id') ?? '',
          examId: params.get('examenId') ?? '',
        })),
        distinctUntilChanged((a, b) => a.sectionId === b.sectionId && a.examId === b.examId),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ sectionId, examId }) => {
        this.localProgress.set(undefined);
        this.sectionId.set(sectionId);
        this.examId.set(examId);
        this.store.load(sectionId, examId);
      });

    this.route.queryParamMap
      ?.pipe(
        map((params) => params.get('inscripcionId')?.trim() ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((enrollmentId) => {
        this.enrollmentId.set(enrollmentId);
        if (enrollmentId) {
          this.activeTab.set('captura');
        }
      });
  }

  private readonly renderInjector = inject(Injector);
  protected selectTab(tab: ExamDetailTab): void {
    this.activeTab.set(tab);
    afterNextRender(
      () => this.document.getElementById('panel-exam-' + tab)?.scrollIntoView?.({ block: 'start' }),
      { injector: this.renderInjector },
    );
  }

  protected onTabKeydown(event: KeyboardEvent): void {
    const order: readonly ExamDetailTab[] = ['referencia', 'captura', 'cuadernillos'];
    const currentIndex = order.indexOf(this.activeTab());
    if (currentIndex === -1) return;

    let nextIndex = -1;
    if (event.key === 'ArrowRight' || (window.innerWidth >= 1024 && event.key === 'ArrowDown')) {
      nextIndex = (currentIndex + 1) % order.length;
    } else if (
      event.key === 'ArrowLeft' ||
      (window.innerWidth >= 1024 && event.key === 'ArrowUp')
    ) {
      nextIndex = (currentIndex - 1 + order.length) % order.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = order.length - 1;
    }
    if (nextIndex === -1) return;

    event.preventDefault();
    const nextTab = order[nextIndex]!;
    this.selectTab(nextTab);
    this.document.getElementById(`tab-exam-${nextTab}`)?.focus();
  }

  protected closeStatement(): void {
    this.store.closeExamStatement();
    this.statementButton()?.nativeElement.focus({ preventScroll: true });
  }

  protected onBookletSubmit(payload: BookletUploadPayload): void {
    this.store.submitBooklet(payload);
  }
}
