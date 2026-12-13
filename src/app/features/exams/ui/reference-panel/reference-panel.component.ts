import { NgTemplateOutlet } from '@angular/common';
import {
  DOCUMENT,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  ElementRef,
  Injector,
  afterNextRender,
  viewChild,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { filter, finalize, takeUntil } from 'rxjs';
import { AuthSessionStore } from '../../../../core/auth/auth-session.store';
import { readHttpError } from '../../../../core/http/http-error.util';
import { EquationEditorComponent } from '../../../../shared/ui/math-expression/equation-editor.component';
import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import { SectionNavigationDirective } from '../../../../shared/ui/section-navigation/section-navigation.directive';
import {
  parseMath,
  serializeMath,
  type MathNode,
} from '../../../../shared/ui/math-expression/math-expression';
import { EXAM_LIMITS, generateIdempotencyKey } from '../../data-access/exams-contract.types';
import type {
  Phase1ExamDetail,
  ReferenceExercise,
  ReferenceStep,
  ResultCriterion,
} from '../../data-access/exams-contract.types';
import {
  REFERENCE_CONFIRMATION,
  type ExamScope,
} from '../../data-access/reference-iteration.ports';

interface ExerciseEntry {
  readonly anchor: string;
  readonly exercise: ReferenceExercise;
  readonly scoreable: boolean;
}

interface StepDraft {
  readonly original: ReferenceStep;
  readonly nodes: MathNode[] | null;
  edited: boolean;
  collision?: boolean;
}

interface ExerciseDraft {
  readonly baseVersion: string;
  readonly entry: ExerciseEntry;
  readonly steps: readonly StepDraft[];
}

interface CriterionDraft {
  readonly target: ResultCriterion['objetivo']['tipo'] | '';
  readonly name: string;
  readonly argument: string;
  readonly expression: string;
  readonly variable: string;
  readonly names: string;
  readonly statementValue: string;
  readonly expected: string;
  readonly maximum: string;
}

const targetLabels = {
  VALOR: 'Valor final',
  VARIABLE: 'Valor de una variable',
  FUNCION: 'Valor de una función en un punto',
  FUNCION_DOMINIO: 'Función y dominio',
  EXPONENCIAL: 'Exponencial de base e',
  ASIGNACIONES: 'Conjunto de asignaciones',
  DEMOSTRACION: 'Demostración',
} satisfies Record<ResultCriterion['objetivo']['tipo'], string>;

const targetHelp = {
  VALOR: 'Usa un número racional, por ejemplo −2 o 3/4.',
  VARIABLE: 'Escribe el valor racional esperado de la variable, por ejemplo 3/4.',
  FUNCION: 'Usa números racionales para el argumento y el resultado, por ejemplo 3/4.',
  FUNCION_DOMINIO: 'Separa la fórmula y el dominio con punto y coma, por ejemplo 1/(x+2); R-{−2}.',
  EXPONENCIAL: 'Escribe la exponencial con exponente racional, por ejemplo exp(2/3).',
  ASIGNACIONES: 'Separa las asignaciones con punto y coma, por ejemplo a=-5; b=-16.',
  DEMOSTRACION: 'Describe la demostración que debe desarrollar el estudiante.',
} satisfies Record<ResultCriterion['objetivo']['tipo'], string>;

function toCriterionDraft(criterion?: ResultCriterion | null): CriterionDraft {
  const target = criterion?.objetivo;
  return {
    target: target?.tipo ?? '',
    name: target?.tipo === 'VARIABLE' || target?.tipo === 'FUNCION' ? target.nombre : '',
    argument: target?.tipo === 'FUNCION' ? target.argumento : '',
    expression: target?.tipo === 'FUNCION_DOMINIO' ? target.expresion : '',
    variable: target?.tipo === 'FUNCION_DOMINIO' ? target.variable : '',
    names: target?.tipo === 'ASIGNACIONES' ? target.nombres.join(', ') : '',
    statementValue: target?.tipo === 'DEMOSTRACION' ? target.valorEnunciado : '',
    expected: criterion?.resultadoEsperado ?? '',
    maximum:
      criterion?.puntajeMaximo?.toLocaleString('en-US', {
        useGrouping: false,
        maximumSignificantDigits: 17,
      }) ?? '',
  };
}

function parseCriterionMaximum(text: string): number | null | undefined {
  const value = text.trim();
  if (!value) return null;
  if (!/^\d+(?:[.,]\d+)?$/u.test(value)) return undefined;
  const maximum = Number(value.replace(',', '.'));
  return maximum > 0 && maximum <= EXAM_LIMITS.MAX_ALLOWED_SCORE ? maximum : undefined;
}

function criterionDraftKey(draft: CriterionDraft): string {
  if (!draft.target) return '';
  return JSON.stringify([
    draft.target,
    draft.target === 'VARIABLE' || draft.target === 'FUNCION' ? draft.name.trim() : '',
    draft.target === 'FUNCION' ? draft.argument.trim() : '',
    draft.target === 'FUNCION_DOMINIO' ? [draft.expression.trim(), draft.variable.trim()] : '',
    draft.target === 'ASIGNACIONES'
      ? draft.names
          .split(',')
          .map((name) => name.trim())
          .sort()
      : '',
    draft.target === 'DEMOSTRACION' ? draft.statementValue.trim() : '',
    draft.expected.trim(),
    draft.maximum.trim().replace(',', '.'),
  ]);
}

function draftStep(original: ReferenceStep): StepDraft {
  return { original, nodes: parseMath(original.latex), edited: false };
}

function toSteps(draft: ExerciseDraft): ReferenceStep[] {
  return draft.steps.map(({ original, nodes, edited }) =>
    edited && nodes ? { ...original, latex: serializeMath(nodes) } : original,
  );
}

@Component({
  selector: 'app-reference-panel',
  imports: [
    NgTemplateOutlet,
    EquationEditorComponent,
    MathExpressionComponent,
    SectionNavigationDirective,
  ],
  templateUrl: './reference-panel.component.html',
  styleUrl: './reference-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReferencePanelComponent {
  readonly exam = input.required<Phase1ExamDetail>();
  readonly scope = input.required<ExamScope>();
  readonly openStatement = output<void>();
  readonly currentExam = output<Phase1ExamDetail>();
  private readonly confirmation = inject(REFERENCE_CONFIRMATION, { optional: true });
  private readonly auth = inject(AuthSessionStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly stepEditor = viewChild(EquationEditorComponent);
  private readonly editorHeading = viewChild<ElementRef<HTMLElement>>('editorHeading');
  private attempt: { fingerprint: string; key: string } | undefined;
  protected readonly activeStep = signal(1);
  protected readonly unresolved = signal<readonly StepDraft[]>([]);

  private readonly logout$ = toObservable(this.auth.hideAcademicContent).pipe(filter(Boolean));

  protected readonly draft = signal<ExerciseDraft | null>(null);
  protected readonly criterion = signal(toCriterionDraft());
  protected readonly criterionTargets = Object.entries(targetLabels);
  protected readonly criterionHelp = targetHelp;
  protected readonly maximumError = computed(() => {
    const criterion = this.criterion();
    return !!criterion.target && parseCriterionMaximum(criterion.maximum) === undefined;
  });
  protected readonly criterionConflict = signal(false);
  protected readonly saving = signal(false);
  protected readonly hasCollisions = computed(
    () => this.draft()?.steps.some((step) => step.collision) ?? false,
  );
  protected readonly message = signal('');
  protected readonly confirmed = signal(false);
  protected readonly available = this.confirmation !== null;
  protected readonly entries = computed(() => {
    const reference = this.exam().referencia;
    const parentKeys = new Set(reference.map(({ clavePadre }) => clavePadre));
    return reference.map((exercise) => ({
      anchor: 'ejercicio-' + exercise.ejercicioId,
      exercise,
      scoreable: !parentKeys.has(exercise.claveEjercicio),
    }));
  });

  protected readonly index = computed(() => {
    const groups: { parent?: string; hasSubparts: boolean; entries: ExerciseEntry[] }[] = [];
    const entries = this.entries();
    for (const entry of entries) {
      const parent = entry.exercise.clavePadre ?? undefined;
      const previous = groups.at(-1);
      if (parent && previous && previous.parent === parent) {
        previous.entries.push(entry);
        previous.hasSubparts = true;
      } else {
        groups.push({
          parent: parent ?? entry.exercise.claveEjercicio,
          hasSubparts: parent !== undefined,
          entries: [entry],
        });
      }
    }
    return groups.map((group) => ({
      ...group,
      headingAnchor:
        group.hasSubparts && group.entries[0].exercise.clavePadre
          ? 'grupo-' + group.entries[0].anchor
          : null,
    }));
  });
  protected readonly indexTargets = computed(() =>
    this.index().flatMap(({ headingAnchor, entries }) => [
      ...(headingAnchor ? [headingAnchor] : []),
      ...entries.map(({ anchor }) => anchor),
    ]),
  );

  protected readonly conflicting = computed(() => {
    const draft = this.draft();
    return !!draft && draft.baseVersion !== this.exam().referenciaVersion;
  });

  protected readonly latestEntry = computed(() => {
    const id = this.draft()?.entry.exercise.ejercicioId;
    return this.entries().find((entry) => entry.exercise.ejercicioId === id);
  });

  protected readingEntry(entry: ExerciseEntry): boolean {
    const draft = this.draft();
    if (!draft) return false;
    return (this.conflicting() ? this.latestEntry()?.anchor : draft.entry.anchor) === entry.anchor;
  }

  protected modify(entry: ExerciseEntry): void {
    const version = this.exam().referenciaVersion;
    if (!version || this.draft()) return;
    this.confirmed.set(false);
    this.message.set('');
    this.attempt = undefined;
    this.unresolved.set([]);
    this.activeStep.set(entry.exercise.pasos[0]?.numero ?? 1);
    this.criterion.set(toCriterionDraft(entry.scoreable ? entry.exercise.criterioResultado : null));
    this.criterionConflict.set(false);
    this.draft.set({ entry, baseVersion: version, steps: entry.exercise.pasos.map(draftStep) });
    this.focusEditor();
  }

  protected selectStep(event: Event): void {
    this.activeStep.set(Number((event.target as HTMLSelectElement).value));
    this.focusEditor();
  }

  private focusEditor(): void {
    afterNextRender(
      () => {
        if (this.stepEditor()) this.stepEditor()?.focus();
        else this.editorHeading()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected replaceStep(step: StepDraft): void {
    const draft = this.draft();
    if (!draft) return;
    this.draft.set({
      ...draft,
      steps: draft.steps.map((item) =>
        item === step ? { ...item, nodes: [{ kind: 'math', value: '' }], edited: true } : item,
      ),
    });
    this.focusEditor();
  }

  protected cancel(): void {
    const anchor = this.draft()?.entry.anchor;
    this.draft.set(null);
    this.unresolved.set([]);
    this.attempt = undefined;
    this.message.set('');
    if (anchor) this.focusModify(anchor);
  }

  private focusModify(anchor: string): void {
    afterNextRender(
      () => {
        const article = this.document.getElementById(anchor);
        const target =
          article?.querySelector<HTMLButtonElement>('.exercise-header button') ??
          this.document.getElementById('solucion-referencia');
        target?.focus();
      },
      { injector: this.injector },
    );
  }

  protected keepDraftOnLatest(): void {
    const draft = this.draft();
    const entry = this.latestEntry();
    const baseVersion = this.exam().referenciaVersion;
    if (!draft || !entry || !baseVersion || !this.conflicting() || this.saving()) return;
    const byNumber = new Map(
      [...this.unresolved(), ...draft.steps.filter((step) => step.edited)].map((step) => [
        step.original.numero,
        step,
      ]),
    );
    const steps = entry.exercise.pasos.map((original) => {
      const local = byNumber.get(original.numero);
      if (!local) return draftStep(original);
      byNumber.delete(original.numero);
      const collision =
        !!local.collision ||
        (original.latex !== local.original.latex &&
          original.latex !== (local.nodes ? serializeMath(local.nodes) : local.original.latex));
      return { ...local, original, collision };
    });
    this.unresolved.set([...byNumber.values()]);
    if (!entry.scoreable) {
      this.criterion.set(toCriterionDraft());
      this.criterionConflict.set(false);
    } else {
      const baseCriterion = criterionDraftKey(
        toCriterionDraft(draft.entry.scoreable ? draft.entry.exercise.criterioResultado : null),
      );
      const newCriterion = toCriterionDraft(entry.exercise.criterioResultado);
      const newKey = criterionDraftKey(newCriterion);
      const localKey = criterionDraftKey(this.criterion());
      if (localKey === baseCriterion && !this.criterionConflict()) this.criterion.set(newCriterion);
      this.criterionConflict.set(
        localKey !== newKey &&
          (this.criterionConflict() || (localKey !== baseCriterion && newKey !== baseCriterion)),
      );
    }
    this.draft.set({ entry, baseVersion, steps });
    if (!steps.some((step) => step.original.numero === this.activeStep())) {
      this.activeStep.set(steps[0]?.original.numero ?? 1);
    }
    this.message.set('');
    this.focusEditor();
  }

  protected resolveStep(step: StepDraft, keepLocal: boolean): void {
    const draft = this.draft();
    if (!draft || this.saving()) return;
    this.draft.set({
      ...draft,
      steps: draft.steps.map((item) =>
        item === step
          ? keepLocal
            ? { ...item, collision: false }
            : draftStep(item.original)
          : item,
      ),
    });
  }

  protected discardRemovedStep(step: StepDraft): void {
    this.unresolved.update((steps) => steps.filter((item) => item !== step));
  }

  protected updateCriterion(field: keyof CriterionDraft, value: string): void {
    if (field === 'target') {
      const target = Object.hasOwn(targetLabels, value) ? (value as CriterionDraft['target']) : '';
      this.criterion.update((criterion) => ({ ...criterion, target }));
    } else {
      this.criterion.update((criterion) => ({ ...criterion, [field]: value }));
    }
  }

  protected resolveCriterion(keepLocal: boolean): void {
    if (!keepLocal)
      this.criterion.set(toCriterionDraft(this.draft()?.entry.exercise.criterioResultado));
    this.criterionConflict.set(false);
  }

  protected criterionLabel({ objetivo }: ResultCriterion): string {
    if (objetivo.tipo === 'VARIABLE') return 'Variable ' + objetivo.nombre;
    if (objetivo.tipo === 'FUNCION') return 'Valor de la función ' + objetivo.nombre;
    if (objetivo.tipo === 'FUNCION_DOMINIO') return 'Función y dominio de ' + objetivo.expresion;
    if (objetivo.tipo === 'ASIGNACIONES') return 'Asignaciones de ' + objetivo.nombres.join(', ');
    return targetLabels[objetivo.tipo];
  }

  private buildCriterion(draft: CriterionDraft): ResultCriterion | null | undefined {
    if (!draft.target) return null;
    const name = draft.name.trim();
    const argument = draft.argument.trim();
    const expected = draft.expected.trim();
    const maximum = parseCriterionMaximum(draft.maximum);
    if (
      !expected ||
      expected.length > 128 ||
      ((draft.target === 'VARIABLE' || draft.target === 'FUNCION') &&
        !/^[a-zA-Z][a-zA-Z0-9]{0,15}$/u.test(name)) ||
      (draft.target === 'FUNCION' && (!argument || argument.length > 128)) ||
      maximum === undefined
    )
      return undefined;

    let target: ResultCriterion['objetivo'];
    switch (draft.target) {
      case 'VALOR':
        target = { tipo: 'VALOR' };
        break;
      case 'VARIABLE':
        target = { tipo: 'VARIABLE', nombre: name };
        break;
      case 'FUNCION':
        target = { tipo: 'FUNCION', nombre: name, argumento: argument };
        break;
      case 'EXPONENCIAL':
        target = { tipo: 'EXPONENCIAL' };
        break;
      case 'FUNCION_DOMINIO': {
        const expression = draft.expression.trim();
        const variable = draft.variable.trim();
        const match = /^(?:[a-zA-Z]+\(([a-zA-Z])\)|[a-zA-Z]+\([a-zA-Z]+\(([a-zA-Z])\)\))$/u.exec(
          expression,
        );
        if (expression.length > 32 || !variable || (match?.[1] ?? match?.[2]) !== variable)
          return undefined;
        target = { tipo: 'FUNCION_DOMINIO', expresion: expression, variable };
        break;
      }
      case 'ASIGNACIONES': {
        const names = draft.names
          .split(',')
          .map((part) => part.trim())
          .sort();
        if (
          names.length < 2 ||
          names.length > 8 ||
          new Set(names).size !== names.length ||
          names.some((part) => !/^[a-zA-Z][a-zA-Z0-9]{0,15}$/u.test(part))
        )
          return undefined;
        target = { tipo: 'ASIGNACIONES', nombres: names };
        break;
      }
      case 'DEMOSTRACION': {
        const statementValue = draft.statementValue.trim();
        if (!statementValue || statementValue.length > 128) return undefined;
        target = { tipo: 'DEMOSTRACION', valorEnunciado: statementValue };
        break;
      }
    }
    return { objetivo: target, resultadoEsperado: expected, puntajeMaximo: maximum };
  }

  protected confirm(): void {
    const draft = this.draft();
    if (
      !this.confirmation ||
      !draft ||
      this.conflicting() ||
      draft.steps.some((step) => step.collision) ||
      this.criterionConflict() ||
      (draft.entry.scoreable && this.maximumError()) ||
      this.unresolved().length ||
      this.saving() ||
      this.auth.hideAcademicContent()
    )
      return;
    const steps = toSteps(draft);
    const lengths = steps.map((step) => Array.from(step.latex).length);
    if (!steps.length || steps.some((step) => !step.latex.trim())) {
      this.message.set('Completa todos los pasos antes de confirmar.');
      return;
    }
    if (
      steps.length > 100 ||
      lengths.some((length) => length > 9000) ||
      lengths.reduce((total, length) => total + length, 0) > 32000
    ) {
      this.message.set(
        'La edición supera el tamaño permitido. Acorta los pasos y vuelve a confirmar.',
      );
      return;
    }
    const criterion = this.criterion();
    const criterionChanged =
      draft.entry.scoreable &&
      criterionDraftKey(criterion) !==
        criterionDraftKey(toCriterionDraft(draft.entry.exercise.criterioResultado));
    const resultCriterion = criterionChanged ? this.buildCriterion(criterion) : undefined;
    if (criterionChanged && resultCriterion === undefined) {
      this.message.set('Revisa el objetivo y el resultado esperado.');
      return;
    }
    const scope = this.scope();
    const edit = {
      baseVersion: draft.baseVersion,
      exerciseId: draft.entry.exercise.ejercicioId,
      steps,
      ...(criterionChanged ? { resultCriterion } : {}),
    };
    const fingerprint = JSON.stringify([scope, edit]);
    if (this.attempt?.fingerprint !== fingerprint) {
      this.attempt = { fingerprint, key: generateIdempotencyKey() };
    }
    this.saving.set(true);
    this.message.set('');
    this.confirmation
      .confirm(scope, { ...edit, idempotencyKey: this.attempt.key })
      .pipe(
        takeUntil(this.logout$),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (
            this.auth.hideAcademicContent() ||
            this.scope().examId !== scope.examId ||
            this.scope().sectionId !== scope.sectionId
          )
            return;
          if (
            result.exam.id !== scope.examId ||
            !result.exam.referenciaVersion ||
            result.exam.referenciaVersion === draft.baseVersion
          ) {
            this.message.set(
              'No se pudo verificar la versión respondida. Conservamos tu borrador.',
            );
            return;
          }
          this.currentExam.emit(result.exam);
          if (result.type === 'confirmed') {
            this.draft.set(null);
            this.confirmed.set(true);
            this.focusModify(draft.entry.anchor);
          }
        },
        error: (error: unknown) => {
          if (readHttpError(error).status === 401) {
            this.auth.redirectOnUnauthorized();
            return;
          }
          const { status, body, code } = readHttpError(error);
          if (status === 400 && typeof body?.['paso'] === 'number') {
            this.activeStep.set(body['paso']);
            this.message.set('Revisa el contenido del paso indicado antes de volver a confirmar.');
            this.focusEditor();
          } else if (status === 400 && criterionChanged) {
            this.message.set(
              'Revisa los datos y el formato del criterio según el objetivo elegido. Conservamos tu borrador.',
            );
          } else if (status === 413) {
            this.message.set('La edición supera el tamaño permitido. Conservamos tu borrador.');
          } else if (code === 'REFERENCIA_NO_DISPONIBLE' || code === 'CLAVE_REUTILIZADA') {
            if (code === 'CLAVE_REUTILIZADA') this.attempt = undefined;
            this.message.set(
              'No se pudo confirmar con la referencia actual. Conservamos tu borrador.',
            );
          } else {
            this.message.set(
              'No se pudo confirmar la edición. Conservamos tu borrador. Puedes volver a confirmar.',
            );
          }
        },
      });
  }
}
