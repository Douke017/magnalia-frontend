import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  ElementRef,
  viewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { SectionNavigationDirective } from '../../../../shared/ui/section-navigation/section-navigation.directive';
import {
  type BookletUploadPayload,
  BOOKLET_STATUS_DISPLAY,
  formatProcessingIssue,
  REFERENCE_STATUS_DISPLAY,
} from '../../data-access/exams-contract.types';
import { ExamDetailStore } from '../../data-access/exam-detail.store';
import { ReferencePanelComponent } from '../../ui/reference-panel/reference-panel.component';
import { ExamStatementDialogComponent } from '../../ui/exam-statement-dialog.component';
import { BookletCapturePanelComponent } from '../../ui/booklet-capture-panel/booklet-capture-panel.component';

interface BookletListItem {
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
    RouterLink,
    QueryStateComponent,
    BookletCapturePanelComponent,
    ReferencePanelComponent,
    ExamStatementDialogComponent,
    SectionNavigationDirective,
  ],
  providers: [ExamDetailStore],
  templateUrl: './exam-detail-page.component.html',
  styleUrl: './exam-detail-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExamDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ExamDetailStore);
  protected readonly formatProcessingIssue = formatProcessingIssue;
  private readonly statementButton = viewChild<ElementRef<HTMLButtonElement>>('statementButton');

  protected readonly sections = [
    { id: 'solucion-referencia', label: 'Solución de referencia' },
    { id: 'capturar-cuadernillo', label: 'Capturar cuadernillo' },
    { id: 'cuadernillos-recibidos', label: 'Cuadernillos recibidos' },
  ] as const;
  protected readonly sectionIds = this.sections.map(({ id }) => id);

  protected readonly scope = computed(() => ({ sectionId: this.sectionId(), examId: this.examId() }));
  protected closeStatement(): void {
    this.store.closeExamStatement();
    this.statementButton()?.nativeElement.focus({ preventScroll: true });
  }

  protected readonly sectionId = signal('');
  protected readonly examId = signal('');
  protected readonly enrollmentId = signal('');

  protected readonly linkExams = computed(() => [
    '/paralelos',
    this.sectionId(),
    'examenes',
  ]);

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

  protected readonly missingWeightsCount = computed(() => {
    const state = this.store.exam();
    if (state.type !== 'loaded' || state.exam.estadoReferencia !== 'LISTA') {
      return 0;
    }
    const parentKeys = new Set(state.exam.referencia.map(({ clavePadre }) => clavePadre));
    return state.exam.referencia.filter(
      (exercise) =>
        !parentKeys.has(exercise.claveEjercicio) &&
        exercise.criterioResultado?.puntajeMaximo == null,
    ).length;
  });

  protected readonly bookletItems = computed<
    readonly BookletListItem[]
  >(() => {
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
        distinctUntilChanged(
          (a, b) => a.sectionId === b.sectionId && a.examId === b.examId,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ sectionId, examId }) => {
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
      });
  }

  protected onBookletSubmit(payload: BookletUploadPayload): void {
    this.store.submitBooklet(payload);
  }
}
