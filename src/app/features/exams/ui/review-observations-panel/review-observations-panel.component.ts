import { ExerciseFilterComponent } from '../exercise-filter.component';
import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type {
  Phase1BookletDetail,
  BookletStatus,
  ProcessingIssue,
  Phase1Observation,
  TranscribedStep,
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
    'Este paso requiere contrastar el método escrito con la solución de referencia.',
    'Conviene contrastar el método escrito con el solucionario.',
  ],
  [
    'No se distingue con certeza el desarrollo de este paso en la página indicada.',
    'El desarrollo no se distingue con claridad.',
  ],
  [
    'Este paso requiere contrastar el método escrito con el solucionario.',
    'Conviene contrastar el método escrito con el solucionario.',
  ],
]);

function findingsByCategory(observations: readonly Phase1Observation[]) {
  const categories = new Map<ObservationCategory, Map<string, Map<string, Phase1Observation>>>();
  for (const observation of observations) {
    const { categoria, detalle, ejercicio, pagina, paso } = observation;
    const findings = categories.get(categoria) ?? new Map();
    const detail = detalle.trim().normalize('NFC');
    const message =
      conciseFindings.get(detail) ??
      detail.replace(
        /^No se distingue con certeza este paso en la rama /u,
        'No se distingue con certeza el desarrollo en la rama ',
      );
    const anchors = findings.get(message) ?? new Map();
    anchors.set(JSON.stringify([ejercicio, pagina, paso]), observation);
    findings.set(message, anchors);
    categories.set(categoria, findings);
  }
  return Array.from(categories, ([category, findings]) => ({
    category,
    findings: Array.from(findings, ([message, anchors]) => ({
      message,
      anchors: Array.from(anchors, ([key, observation]) => ({ key, observation })).sort(
        (a, b) =>
          a.observation.pagina - b.observation.pagina || a.observation.paso - b.observation.paso,
      ),
    })),
  }));
}

@Component({
  selector: 'app-review-observations-panel',
  imports: [MathExpressionComponent, ExerciseFilterComponent],
  templateUrl: './review-observations-panel.component.html',
  styleUrl: './review-observations-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReviewObservationsPanelComponent {
  readonly observations = input.required<readonly Phase1Observation[]>();
  readonly comparedReference = input<Phase1BookletDetail['referenciaComparada']>(null);
  readonly contextInHeader = input(false);
  readonly hasAssessment = input(false);
  readonly state = input.required<BookletStatus>();
  readonly estimatedScore = input.required<number | null>();
  readonly maximumScore = input.required<number | null>();
  readonly issue = input<readonly ProcessingIssue[]>([]);
  readonly selectPage = output<number>();
  readonly selectEvidence = output<Phase1Observation>();

  protected observationPage(observations: readonly Phase1Observation[]): number {
    return observations[0].pagina;
  }

  protected openPage(page: number, event: Event): void {
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.focus({ preventScroll: true });
    }
    this.selectPage.emit(page);
  }

  protected openEvidence(observation: Phase1Observation, event: Event): void {
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.focus({ preventScroll: true });
    }
    this.selectEvidence.emit(observation);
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

  readonly steps = input<readonly TranscribedStep[]>([]);
  readonly labels = input<ReadonlyMap<string, string>>(new Map());
  protected readonly filter = signal<string | null>(null);
  protected readonly active = computed(
    () => this.exercises().find((group) => group.key === this.filter()) ?? this.exercises()[0],
  );

  protected readonly exercises = computed(() => {
    const byExercise = new Map<string, Phase1Observation[]>();
    for (const observation of this.observations()) {
      const step = this.steps().find(
        (step) =>
          step.pagina === observation.pagina &&
          step.paso === observation.paso &&
          step.ejercicio === observation.ejercicio,
      );
      const label = step?.ejercicioId ? this.labels().get(step.ejercicioId) : undefined;
      const key = label
        ? exerciseKey(label)
        : (step?.pasoId && step.ejercicioId === null) ||
            (this.contextInHeader() && isUnidentifiedExercise(observation.ejercicio))
          ? 'sin identificar'
          : exerciseKey(observation.ejercicio);
      const group = byExercise.get(key) ?? [];
      group.push(observation);
      byExercise.set(key, group);
    }
    const reference = this.comparedReference()?.ejercicios ?? [];
    return Array.from(byExercise, ([key, observations]) => {
      const exercise =
        /^\d/u.test(key) || key === 'sin identificar' ? key : observations[0].ejercicio;
      return {
        key,
        exercise: key,
        label: exerciseDisplayLabel(exercise),
        observations,
        pages: [...new Set(observations.map(({ pagina }) => pagina))].sort((a, b) => a - b),
        categories: findingsByCategory(observations),
        references: reference.filter((entry) => exerciseKey(entry.ejercicio) === key),
      };
    }).sort((a, b) => compareExerciseLabels(a.exercise, b.exercise));
  });
}
