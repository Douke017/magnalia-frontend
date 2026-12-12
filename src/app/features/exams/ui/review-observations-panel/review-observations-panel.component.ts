import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type {
  Phase1BookletDetail,
  BookletStatus,
  ProcessingIssue,
  Phase1Observation,
} from '../../data-access/exams-contract.types';

import {
  compareExerciseLabels,
  exerciseDisplayLabel,
  exerciseKey,
  isUnidentifiedExercise,
} from '../exercise-key';

type ObservationCategory = Phase1Observation['categoria'];
const conciseFindings = new Map([
  [
    'No se distingue con certeza el desarrollo de este paso en la página indicada.',
    'El desarrollo no se distingue con claridad.',
  ],
  [
    'Este paso requiere contrastar el método escrito con la solución de referencia.',
    'Conviene contrastar el método escrito con la solución de referencia.',
  ],
]);

function findingsByCategory(observations: readonly Phase1Observation[]) {
  const categories = new Map<ObservationCategory, Set<string>>();
  for (const { categoria, detalle } of observations) {
    const findings = categories.get(categoria) ?? new Set<string>();
    const detail = detalle.trim().normalize('NFC');
    findings.add(
      conciseFindings.get(detail) ??
        detail.replace(
          /^No se distingue con certeza este paso en la rama /u,
          'No se distingue con certeza el desarrollo en la rama ',
        ),
    );
    categories.set(categoria, findings);
  }
  return Array.from(categories, ([category, findings]) => ({
    category,
    findings: [...findings],
  }));
}

@Component({
  selector: 'app-review-observations-panel',
  standalone: true,
  imports: [MathExpressionComponent],
  templateUrl: './review-observations-panel.component.html',
  styleUrl: './review-observations-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReviewObservationsPanelComponent {
  readonly observations = input.required<readonly Phase1Observation[]>();
  readonly comparedReference = input<Phase1BookletDetail['referenciaComparada']>(null);
  readonly contextInHeader = input(false);
  readonly state = input.required<BookletStatus>();
  readonly estimatedScore = input.required<number | null>();
  readonly maximumScore = input.required<number | null>();
  readonly issue = input<readonly ProcessingIssue[]>([]);
  readonly selectPage = output<number>();

  protected observationPage(observations: readonly Phase1Observation[]): number {
    return observations[0].pagina;
  }

  protected openPage(page: number, event: Event): void {
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.focus({ preventScroll: true });
    }
    this.selectPage.emit(page);
  }

  protected readonly categories = {
    ERROR_SUSTENTADO: { text: 'Error sustentado', cssClass: 'state-badge--error' },
    DUDA_DE_LECTURA: { text: 'Duda de lectura', cssClass: 'state-badge--warning' },
    PROCEDIMIENTO_POR_REVISAR: {
      text: 'Procedimiento por revisar',
      cssClass: 'state-badge--progress',
    },
  } satisfies Record<Phase1Observation['categoria'], { text: string; cssClass: string }>;

  protected readonly uncertainReadingWithoutEstimate = computed(
    () =>
      this.state() === 'LISTO' &&
      this.estimatedScore() === null &&
      this.issue().some(({ codigo: code }) => code === 'LECTURA_DUDOSA'),
  );

  protected readonly exercises = computed(() => {
    const byExercise = new Map<string, Phase1Observation[]>();
    for (const observation of this.observations()) {
      const label =
        this.contextInHeader() && isUnidentifiedExercise(observation.ejercicio)
          ? 'Sin identificar'
          : observation.ejercicio;
      const group = byExercise.get(label) ?? [];
      group.push(observation);
      byExercise.set(label, group);
    }
    const reference = this.comparedReference()?.ejercicios ?? [];
    return Array.from(byExercise, ([exercise, observations]) => {
      const key = exerciseKey(exercise);
      return {
        exercise,
        label: exerciseDisplayLabel(exercise),
        observations,
        pages: [...new Set(observations.map(({ pagina }) => pagina))].sort((a, b) => a - b),
        categories: findingsByCategory(observations),
        references: reference.filter((entry) => exerciseKey(entry.ejercicio) === key),
      };
    }).sort((a, b) => compareExerciseLabels(a.exercise, b.exercise));
  });
}
