import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { RouterLink } from '@angular/router';

export type QueryStateVariant =
  | 'loading'
  | 'empty'
  | 'error'
  | 'not-found';

@Component({
  selector: 'app-query-state',
  imports: [RouterLink],
  templateUrl: './query-state.component.html',
  styleUrl: './query-state.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QueryStateComponent {
  readonly variant = input.required<QueryStateVariant>();
  readonly title = input.required<string>();
  readonly message = input<string | null>(null);
  readonly actionText = input<string | null>(null);
  readonly backAction = input(false);
  readonly actionLink = input<string | readonly string[] | null>(null);
  readonly headingLevel = input<'h1' | 'h2' | 'p'>('h2');
  readonly testId = input<string | null>(null);
  readonly actionTestId = input<string | null>(null);

  readonly action = output<void>();

  protected readonly isAlert = computed(
    () =>
      this.variant() === 'error' || this.variant() === 'not-found',
  );

  protected readonly ariaRole = computed(() =>
    this.isAlert() ? 'alert' : 'status',
  );

  protected readonly ariaLive = computed(() =>
    this.isAlert() ? 'assertive' : 'polite',
  );

  protected onActionClick(): void {
    this.action.emit();
  }
}
