import {
  afterNextRender,
  computed,
  DestroyRef,
  Directive,
  DOCUMENT,
  inject,
  input,
  NgZone,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { animationFrameScheduler, auditTime, fromEvent, merge } from 'rxjs';

@Directive({
  selector: '[appSectionNavigation]',
  exportAs: 'sectionNavigation',
})
export class SectionNavigationDirective {
  readonly targets = input.required<readonly string[]>({ alias: 'appSectionNavigation' });

  private readonly document = inject(DOCUMENT);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly selected = signal<string | undefined>(undefined);
  private jumpScrollTop: number | undefined;

  readonly current = computed(() => {
    const targets = this.targets();
    const selected = this.selected();
    return selected && targets.includes(selected) ? selected : targets[0];
  });

  constructor() {
    afterNextRender(() => {
      const viewport = this.document.defaultView;
      if (!viewport) return;

      this.zone.runOutsideAngular(() => {
        merge(fromEvent(viewport, 'scroll', { passive: true }), fromEvent(viewport, 'resize'))
          .pipe(auditTime(0, animationFrameScheduler), takeUntilDestroyed(this.destroyRef))
          .subscribe(() => this.updateCurrent(viewport));
        this.updateCurrent(viewport);
      });
    });
  }

  goTo(id: string): void {
    const target = this.document.getElementById(id);
    if (!target) return;

    this.selected.set(id);
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: 'start' });
    // The last two targets can share the same scroll position at the end of the page.
    this.jumpScrollTop = this.document.defaultView?.scrollY;
  }

  private updateCurrent(viewport: Window): void {
    if (viewport.scrollY === this.jumpScrollTop) return;
    this.jumpScrollTop = undefined;

    const targets = this.targets();
    const scroller = this.document.scrollingElement;
    const atBottom =
      !!scroller && scroller.scrollTop > 0 &&
      scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
    let current = targets[0];

    for (const id of targets) {
      const target = this.document.getElementById(id);
      if (!target) continue;

      const { top, width } = target.getBoundingClientRect();
      if (width === 0) continue;

      const margin = Number.parseFloat(viewport.getComputedStyle(target).scrollMarginTop) || 0;
      if (top <= margin + 1 || (atBottom && top < viewport.innerHeight)) current = id;
    }

    if (current !== this.current()) this.zone.run(() => this.selected.set(current));
  }
}
