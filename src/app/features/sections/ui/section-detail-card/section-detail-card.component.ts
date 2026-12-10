import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { SemesterLabelPipe } from '../../../../shared/pipes/semester-label.pipe';
import type { SectionSummary } from '../../data-access/section-summary.model';

@Component({
  selector: 'app-section-detail-card',
  imports: [SemesterLabelPipe],
  templateUrl: './section-detail-card.component.html',
  styleUrl: './section-detail-card.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SectionDetailCardComponent {
  readonly section = input.required<SectionSummary>();
}
