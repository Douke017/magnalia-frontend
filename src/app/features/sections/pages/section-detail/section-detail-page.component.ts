import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { SectionDetailStore } from '../../data-access/section-detail.store';
import { ElementsPanelComponent } from '../../ui/elements-panel/elements-panel.component';
import { RosterPanelComponent } from '../../ui/roster-panel/roster-panel.component';
import { SectionDetailCardComponent } from '../../ui/section-detail-card/section-detail-card.component';

@Component({
  selector: 'app-section-detail-page',
  imports: [
    RouterLink,
    QueryStateComponent,
    SectionDetailCardComponent,
    ElementsPanelComponent,
    RosterPanelComponent,
  ],
  providers: [SectionDetailStore],
  templateUrl: './section-detail-page.component.html',
  styleUrl: './section-detail-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SectionDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  protected readonly store = inject(SectionDetailStore);

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => params.get('id') ?? ''),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((id) => {
        this.store.load(id);
      });
  }

  protected retry(): void {
    this.store.retry();
  }

  protected goToSection(event: Event, sectionId: string): void {
    event.preventDefault();
    const target = this.document.getElementById(sectionId);
    if (target) {
      target.focus();
      target.scrollIntoView?.({ block: 'start' });
    }
  }
}
