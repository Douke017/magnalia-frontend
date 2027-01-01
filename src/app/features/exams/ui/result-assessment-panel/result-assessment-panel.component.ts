import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MathExpressionComponent } from '../../../../shared/ui/math-expression/math-expression.component';
import {
  formatPoints,
  formatProvisionalScore,
  type Phase1BookletDetail,
  type TranscribedStep,
} from '../../data-access/exams-contract.types';
import { compareExerciseLabels, exerciseDisplayLabel, exerciseKey } from '../exercise-key';

type Assessment = NonNullable<Phase1BookletDetail['valoracionPorResultado']>;
const statusLabels: Record<Assessment['items'][number]['estado'], string> = {
  CORRECTO: 'Correcto',
  INCORRECTO: 'Incorrecto',
  INCONCLUSO: 'Inconcluso',
  PENDIENTE: 'Requiere revisión',
};

@Component({
  selector: 'app-result-assessment-panel',
  imports: [MathExpressionComponent],
  templateUrl: './result-assessment-panel.component.html',
  styleUrl: './result-assessment-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResultAssessmentPanelComponent {
  readonly assessment = input.required<Assessment>();
  readonly total = input.required<number | null>();
  readonly transcription = input.required<readonly TranscribedStep[]>();
  readonly comparedReference = input<Phase1BookletDetail['referenciaComparada']>(null);
  readonly pageNumbers = input.required<readonly number[]>();
  readonly showPage = output<number>();
  readonly openReading = output<void>();
  readonly canGrade = input(false);
  readonly grade = output<string>();
  readonly showStep = output<TranscribedStep>();
  readonly showStepEvidence = output<TranscribedStep>();
  protected readonly formatPoints = formatPoints;
  protected readonly formatProvisionalScore = formatProvisionalScore;

  protected readonly rows = computed(() => {
    const assessment = this.assessment();
    const comparison = this.comparedReference();
    const referenceKeys = new Map<string, string>();
    if (
      comparison?.referenciaVersion === assessment.referenciaVersion &&
      comparison.cuadernilloVersion === assessment.cuadernilloVersion
    ) {
      for (const entry of comparison.ejercicios) {
        referenceKeys.set(entry.ejercicioId, entry.claveEjercicio);
      }
    }
    return [...assessment.items]
      .sort((a, b) => compareExerciseLabels(a.ejercicio, b.ejercicio))
      .map((item) => {
        const evidence = item.evidencia;
        const key = referenceKeys.get(item.ejercicioId) ?? exerciseKey(item.ejercicio);
        const matches = evidence
          ? this.transcription().filter(
              (step) =>
                step.pagina === evidence.pagina &&
                step.paso === evidence.paso &&
                (evidence.ejercicio === undefined
                  ? exerciseKey(step.ejercicio) === key
                  : step.ejercicio === evidence.ejercicio),
            )
          : [];
        return {
          item,
          title: exerciseDisplayLabel(item.ejercicio),
          status: item.revisadoPorDocente ? 'Revisado' : statusLabels[item.estado],
          step: matches.length === 1 ? matches[0] : undefined,
          hasPage: evidence !== null && this.pageNumbers().includes(evidence.pagina),
        };
      });
  });

  protected openPage(page: number, event: Event, step?: TranscribedStep): void {
    if (event.currentTarget instanceof HTMLElement)
      event.currentTarget.focus({ preventScroll: true });
    if (step) {
      this.showStepEvidence.emit(step);
      return;
    }
    this.showPage.emit(page);
  }
}
