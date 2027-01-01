import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';

interface HeaderPreview {
  readonly prepared?: {
    readonly exposedName?: boolean;
    readonly pendingNameReview?: boolean;
    readonly uncertainHeader?: boolean;
    readonly studentHints?: readonly string[];
    readonly masks?: readonly unknown[];
  };
  readonly headerReviewed?: boolean;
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
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  focusReview(): void {
    const title = this.title().nativeElement;
    title.focus({ preventScroll: true });
    title.scrollIntoView?.({ block: 'start' });
  }

  readonly pages = input.required<readonly HeaderPreview[]>();
  readonly busy = input.required<boolean>();
  readonly canReview = input.required<boolean>();
  readonly confirmed = input.required<boolean>();
  readonly confirmedChange = output<boolean>();
  readonly headerReview = output<{ key: string; reviewed: boolean }>();
  readonly conceal = output<number>();
  readonly inspect = output<number>();
  readonly headerStatus = output<{ key: string; url: string; state: 'loaded' | 'failed' }>();
}
