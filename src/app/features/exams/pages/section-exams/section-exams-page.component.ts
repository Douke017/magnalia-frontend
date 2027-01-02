import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { ProcessingProgressComponent } from '../../ui/processing-progress/processing-progress.component';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { materializeBrowserFile } from '../../../../shared/util/materialize-file';
import {
  REFERENCE_STATUS_DISPLAY,
  type Phase1Exam,
  EXAM_LIMITS,
  formatBinarySize,
} from '../../data-access/exams-contract.types';
import { SectionExamsStore } from '../../data-access/section-exams.store';

interface ExamSummaryItem {
  readonly id: string;
  readonly title: string;
  readonly elementName: string;
  readonly scoreText: string;
  readonly statusLabel: string;
  readonly statusTone: 'progress' | 'ok' | 'warning' | 'error';
  readonly link: readonly string[];
  readonly queryParams: Readonly<{ inscripcionId: string }> | null;
}

function requiredTextValidator(
  control: AbstractControl<string>,
): ValidationErrors | null {
  return control.value.trim().length > 0 ? null : { required: true };
}

function optionalScoreValidator(
  control: AbstractControl<number | null>,
): ValidationErrors | null {
  const value = control.value;
  if (value === null) {
    return null;
  }
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > EXAM_LIMITS.MAX_STATEMENT_SCORE ||
    Math.round(value * 100) / 100 !== value
  ) {
    return { invalidScore: true };
  }
  return null;
}

@Component({
  selector: 'app-section-exams-page',
  imports: [ProcessingProgressComponent, ReactiveFormsModule, RouterLink, QueryStateComponent],
  providers: [SectionExamsStore],
  templateUrl: './section-exams-page.component.html',
  styleUrl: './section-exams-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SectionExamsPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly store = inject(SectionExamsStore);

  private readonly fileInput =
    viewChild<ElementRef<HTMLInputElement>>('fileInput');

  protected readonly sectionId = signal('');
  protected readonly enrollmentId = signal('');
  protected readonly fileSelected = signal<File | null>(null);
  private fileSelectionSeq = 0;
  protected readonly errorFile = signal<string | null>(null);

  protected readonly form = this.fb.group({
    elementId: ['', [Validators.required]],
    title: ['', [requiredTextValidator, Validators.maxLength(180)]],
    maximumScore: this.fb.control<number | null>(null, [
      optionalScoreValidator,
    ]),
  });

  protected readonly linkSection = computed(() => [
    '/paralelos',
    this.sectionId(),
  ]);

  protected readonly fileSize = computed(() => {
    const file = this.fileSelected();
    return file ? formatBinarySize(file.size) : '';
  });

  protected readonly submitting = computed(
    () => this.store.submission().type === 'submitting',
  );

  protected readonly examItems = computed<readonly ExamSummaryItem[]>(
    () => {
      const state = this.store.exams();
      if (state.type !== 'loaded') {
        return [];
      }
      const sectionId = this.sectionId();
      const currentEnrollment = this.enrollmentId();
      const queryParams = currentEnrollment
        ? { inscripcionId: currentEnrollment }
        : null;
      const elementNames = this.store.elementNamesById();
      return state.exams.map((exam: Phase1Exam) => {
        const meta = REFERENCE_STATUS_DISPLAY[exam.estadoReferencia];
        return {
          id: exam.id,
          title: exam.titulo,
          elementName:
            elementNames.get(exam.elementoId) ?? 'Elemento del paralelo',
          scoreText:
            exam.puntajeMaximo !== null
              ? `Escala orientativa: ${exam.puntajeMaximo} pts`
              : 'Sin escala de puntaje',
          statusLabel: meta.label,
          statusTone: meta.tone,
          link: ['/paralelos', sectionId, 'examenes', exam.id],
          queryParams,
        };
      });
    },
  );

  constructor() {
    effect(() => {
      const state = this.store.elements();
      if (state.type !== 'loaded') {
        return;
      }
      const selected = this.form.controls.elementId.value;
      if (
        selected &&
        !state.elements.some((item) => item.id === selected)
      ) {
        this.form.controls.elementId.reset('');
      }
    });
  }

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => params.get('id') ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((id) => {
        this.sectionId.set(id);
        this.fileSelected.set(null);
        this.errorFile.set(null);
        this.clearInputFile();
        this.store.load(id);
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

  protected onFieldEdit(): void {
    this.store.clearSubmissionError();
  }

  protected onFileSelection(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    const file = inputEl?.files?.[0] ?? null;
    const seq = ++this.fileSelectionSeq;
    this.fileSelected.set(file);
    this.errorFile.set(null);
    this.store.clearSubmissionError();
    if (file) {
      void materializeBrowserFile(file).then((detached) => {
        if (this.fileSelectionSeq === seq && this.fileSelected() === file) {
          this.fileSelected.set(detached);
        }
      });
    }
  }

  protected submit(event?: Event): void {
    event?.preventDefault();
    if (this.submitting()) {
      return;
    }

    this.form.markAllAsTouched();
    const file = this.fileSelected();
    if (!file) {
      this.errorFile.set('Adjunta el enunciado en PDF, JPG o PNG.');
    } else {
      this.errorFile.set(null);
    }

    const elementState = this.store.elements();
    const values = this.form.getRawValue();
    if (
      elementState.type !== 'loaded' ||
      !elementState.elements.some((el) => el.id === values.elementId)
    ) {
      this.form.controls.elementId.reset('');
      this.form.controls.elementId.markAsTouched();
      return;
    }

    if (this.form.invalid || !file) {
      return;
    }

    this.store.register(
      {
        elementId: values.elementId,
        title: values.title.trim(),
        file,
        maximumScore: values.maximumScore === 0 ? null : values.maximumScore,
      },
      this.enrollmentId() || null,
    );
  }

  protected showFieldError(
    field: 'elementId' | 'title' | 'maximumScore',
  ): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || control.dirty);
  }

  private clearInputFile(): void {
    const inputEl = this.fileInput()?.nativeElement;
    if (inputEl) {
      inputEl.value = '';
    }
  }
}
