import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { SemesterLabelPipe } from '../../../../shared/pipes/semester-label.pipe';
import type { SectionSummary } from '../../data-access/section-summary.model';

@Component({
  selector: 'app-section-card',
  imports: [RouterLink, SemesterLabelPipe],
  templateUrl: './section-card.component.html',
  styleUrl: './section-card.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SectionCardComponent {
  readonly section = input.required<SectionSummary>();

  protected readonly accessibleLabel = computed(() => {
    const item = this.section();
    return `${item.materia.nombre}, ${item.materia.codigo}, ${item.designacion}, Semestre ${item.semestre.periodo}`;
  });
}
