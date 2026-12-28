import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

interface HeaderPreview {
  readonly key: string;
  readonly previewUrl: string | null;
  readonly headerState?: 'loaded' | 'failed';
}

@Component({
  selector: 'app-booklet-privacy',
  templateUrl: './booklet-privacy.component.html',
  styleUrl: './booklet-privacy.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookletPrivacyComponent {
  readonly pages = input.required<readonly HeaderPreview[]>();
  readonly busy = input.required<boolean>();
  readonly canReview = input.required<boolean>();
  readonly confirmed = input.required<boolean>();
  readonly confirmedChange = output<boolean>();
  readonly inspect = output<number>();
  readonly edit = output<number>();
  readonly headerStatus = output<{ key: string; url: string; state: 'loaded' | 'failed' }>();
}
