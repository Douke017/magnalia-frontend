import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  formatPoints,
  formatProvisionalScore,
  type Phase1BookletDetail,
} from '../../data-access/exams-contract.types';
import { compareExerciseLabels, exerciseDisplayLabel } from '../exercise-key';

type Assessment = NonNullable<Phase1BookletDetail['valoracionPorResultado']>;

@Component({
  selector: 'app-score-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let result = assessment();
    @let maximum = result.puntajeMaximo;
    @let score = total();
    <section aria-labelledby="score-summary-title">
      <h2 id="score-summary-title">Resumen de puntos</h2>
      @if (percent(); as ring) {
        <div class="ring" [style.--angle]="ring.angle" aria-hidden="true">
          <b>{{ ring.label }}%</b>
        </div>
      }
      @if (score === null) {
        @if (provisional(result) !== null) {
          <span>Subtotal · Corrección pendiente</span>
        }
        <strong data-testid="assessment-subtotal">{{ provisional(result) ?? 'Pendiente' }}</strong>
      }
      <span [class.sr-only]="score === null">Total del enunciado</span>
      <strong data-testid="assessment-total" [class.sr-only]="score === null">
        @if (score !== null) {
          {{ maximum === null ? format(score) : format(score) + ' de ' + format(maximum) }} puntos
        } @else {
          Pendiente
        }
      </strong>
      <span class="sr-only"
        >Escala del enunciado
        <span data-testid="assessment-scale">{{
          maximum === null ? 'No definida' : format(maximum) + ' puntos'
        }}</span>
      </span>
      <details>
        <summary>Ver detalle de puntaje</summary>
        <ul>
          @for (row of rows(); track row.ejercicioId) {
            @let points = row.puntos;
            @let max = row.puntajeMaximo;
            <li>
              <span>{{ label(row.ejercicio) }}</span>
              <b>{{
                points === null
                  ? 'Pendiente'
                  : format(points) + (max === null ? '' : ' / ' + format(max))
              }}</b>
              @if (points !== null && max !== null && max > 0 && points <= max) {
                <div aria-hidden="true"><i [style.width.%]="(100 * points) / max"></i></div>
              }
            </li>
          }
        </ul>
      </details>
    </section>
  `,
  styles: `
    section {
      padding: 14px;
      border: 1px solid var(--rule);
      border-radius: 16px;
      background: var(--surface);
      font-size: 0.81rem;
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    h2 {
      margin: 0 0 10px;
      font: 700 1.15rem/1.2 var(--font-serif);
    }
    strong {
      display: block;
      color: var(--burgundy-pro);
      font-size: 1.1rem;
    }
    .ring {
      display: grid;
      place-items: center;
      width: 106px;
      aspect-ratio: 1;
      margin: 10px auto 14px;
      border-radius: 50%;
      background: conic-gradient(var(--burgundy-pro) var(--angle), var(--rule) 0);
    }
    .ring b {
      background: var(--surface);
      width: 82px;
      aspect-ratio: 1;
      display: grid;
      place-items: center;
      border-radius: 50%;
      font-size: 1.15rem;
      color: var(--burgundy-pro);
    }
    summary {
      min-height: 44px;
      padding-block-start: 14px;
      cursor: pointer;
      font-weight: 700;
      color: var(--burgundy-pro);
    }
    ul {
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: 12px;
    }
    li div,
    i {
      height: 7px;
      border-radius: 8px;
    }
    li div {
      width: 100%;
      background: var(--rule);
    }
    i {
      display: block;
      background: var(--burgundy-pro);
    }
  `,
})
export class ScoreSummaryComponent {
  readonly assessment = input.required<Assessment>();
  readonly total = input.required<number | null>();
  protected readonly provisional = formatProvisionalScore;
  protected readonly format = formatPoints;
  protected readonly label = exerciseDisplayLabel;
  protected readonly percent = computed(() => {
    const max = this.assessment().puntajeMaximo;
    const score = this.total() ?? this.assessment().subtotal?.puntos;
    if (max === null || max <= 0 || score == null || score < 0 || score > max) return null;
    const ratio = score / max;
    return { angle: ratio * 360 + 'deg', label: formatPoints(Math.round(ratio * 1000) / 10) };
  });
  protected readonly rows = computed(() =>
    [...this.assessment().items].sort((a, b) => compareExerciseLabels(a.ejercicio, b.ejercicio)),
  );
}
