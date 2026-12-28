import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  OnInit,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { SectionDetailStore } from '../../data-access/section-detail.store';
import { SubjectRubricStore } from '../../data-access/subject-rubric.store';
import { ElementsPanelComponent } from '../../ui/elements-panel/elements-panel.component';
import { RosterPanelComponent } from '../../ui/roster-panel/roster-panel.component';
import { SectionDetailCardComponent } from '../../ui/section-detail-card/section-detail-card.component';
import {
  type CriterionPatchEvent,
  SubjectRubricPanelComponent,
} from '../../ui/subject-rubric-panel/subject-rubric-panel.component';

@Component({
  selector: 'app-section-detail-page',
  imports: [
    RouterLink,
    QueryStateComponent,
    SectionDetailCardComponent,
    ElementsPanelComponent,
    SubjectRubricPanelComponent,
    RosterPanelComponent,
  ],
  providers: [SectionDetailStore, SubjectRubricStore],
  templateUrl: './section-detail-page.component.html',
  styleUrl: './section-detail-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SectionDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  protected readonly store = inject(SectionDetailStore);
  protected readonly rubricStore = inject(SubjectRubricStore);

  constructor() {
    effect(() => {
      const state = this.store.state();
      if (state.type === 'loaded') {
        const sectionId = state.section.id;
        untracked(() => {
          this.rubricStore.load(sectionId);
          if (this.route.snapshot?.fragment === 'seccion-rubrica') {
            afterNextRender(() => this.focusSection('seccion-rubrica'), { injector: this.injector });
          }
        });
      }
    });
  }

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

  protected patchRubricCriterion(event: CriterionPatchEvent): void {
    this.rubricStore.updateCriterion(event.draftKey, event.patch);
  }

  protected goToSection(event: Event, sectionId: string): void {
    event.preventDefault();
    this.focusSection(sectionId);
  }

  private focusSection(sectionId: string): void {
    const target = this.document.getElementById(sectionId);
    if (target) {
      target.focus();
      target.scrollIntoView?.({ block: 'start' });
    }
  }
}
