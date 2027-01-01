import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import { SectionNavigationDirective } from '../../../../shared/ui/section-navigation/section-navigation.directive';
import { isReliableStepRegion } from '../step-region';
import type { TranscribedStep } from '../../data-access/exams-contract.types';
import {
  compareExerciseLabels,
  exerciseDisplayLabel,
  exerciseKey,
  exerciseParent,
  isUnidentifiedExercise,
} from '../exercise-key';

interface Exercise {
  readonly key: string;
  readonly id: string;
  readonly label: string;
  readonly parent?: string;
  readonly steps: TranscribedStep[];
}

interface ExerciseGroup {
  readonly key: string;
  readonly headingId: string;
  readonly label: string;
  readonly unidentified: boolean;
  readonly main?: Exercise;
  readonly subparts: Exercise[];
  readonly pages: Set<number>;
}

const exerciseId = (key: string) => 'cuadernillo-ejercicio-' + encodeURIComponent(key);
const UNIDENTIFIED = 'sin identificar';

function transcriptionKey(label: string): string {
  return isUnidentifiedExercise(label) ? UNIDENTIFIED : exerciseKey(label);
}

@Component({
  selector: 'app-transcription-panel',
  imports: [NgTemplateOutlet, MathExpressionComponent, SectionNavigationDirective],
  templateUrl: './transcription-panel.component.html',
  styleUrl: './transcription-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TranscriptionPanelComponent {
  private readonly document = inject(DOCUMENT);
  readonly steps = input.required<readonly TranscribedStep[]>();
  readonly activePage = input<number | null>(null);
  readonly editStep = output<TranscribedStep>();
  readonly viewStep = output<TranscribedStep>();
  readonly canEdit = input(false);
  readonly selectPage = output<number>();

  protected readonly hasRegion = isReliableStepRegion;

  protected stepId(step: TranscribedStep): string {
    return `${exerciseId(step.ejercicio)}-pagina-${step.pagina}-paso-${step.paso}`;
  }

  focusStep(step: TranscribedStep): void {
    const target = this.document.getElementById(this.stepId(step));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'center' });
  }

  protected readonly exercises = computed(() => {
    const entries = new Map<string, Exercise>();
    function entry(key: string, label: string): Exercise {
      let exercise = entries.get(key);
      if (!exercise) {
        exercise = {
          key,
          label: exerciseDisplayLabel(exerciseParent(key) ? key : label),
          id: exerciseId(key),
          parent: exerciseParent(key),
          steps: [],
        };
        entries.set(key, exercise);
      }
      return exercise;
    }

    for (const step of this.steps()) {
      const key = step.pasoId && step.ejercicioId === null
        ? UNIDENTIFIED
        : transcriptionKey(step.ejercicio);
      entry(key, key === UNIDENTIFIED ? 'Sin identificar' : step.ejercicio).steps.push(step);
    }

    const groups = new Map<string, ExerciseGroup>();
    for (const exercise of entries.values()) {
      exercise.steps.sort(
        (a, b) =>
          (exercise.key === UNIDENTIFIED ? compareExerciseLabels(a.ejercicio, b.ejercicio) : 0) ||
          a.pagina - b.pagina ||
          a.paso - b.paso,
      );
      const groupKey = exercise.parent ?? exercise.key;
      const unidentified = groupKey === UNIDENTIFIED;
      const group = groups.get(groupKey) ?? {
        key: groupKey,
        headingId: exerciseId(groupKey),
        label: /^\d+$/u.test(groupKey) ? exerciseDisplayLabel(groupKey) : exercise.label,
        unidentified,
        main: entries.get(groupKey),
        subparts: [],
        pages: new Set<number>(),
      };
      if (exercise.parent) group.subparts.push(exercise);
      for (const { pagina: page } of exercise.steps) group.pages.add(page);
      groups.set(groupKey, group);
    }
    return [...groups.values()]
      .sort((a, b) => compareExerciseLabels(a.label, b.label))
      .map((group) => ({
        ...group,
        subparts: group.subparts.sort((a, b) => compareExerciseLabels(a.label, b.label)),
        pages: [...group.pages].sort((a, b) => a - b),
      }));
  });

  protected readonly destinations = computed(() =>
    this.exercises().flatMap(({ headingId, subparts }) => [
      headingId,
      ...subparts.map(({ id }) => id),
    ]),
  );

  protected openPage(page: number, event: Event): void {
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.focus({ preventScroll: true });
    }
    this.selectPage.emit(page);
  }
}
