import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AssignmentCountPipe } from '../../../../shared/pipes/assignment-count.pipe';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { MySectionsStore } from '../../data-access/my-sections.store';
import { SectionCardComponent } from '../../ui/section-card/section-card.component';

@Component({
  selector: 'app-my-sections-page',
  imports: [
    RouterLink,
    QueryStateComponent,
    SectionCardComponent,
    AssignmentCountPipe,
  ],
  providers: [MySectionsStore],
  templateUrl: './my-sections-page.component.html',
  styleUrl: './my-sections-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MySectionsPageComponent implements OnInit {
  protected readonly store = inject(MySectionsStore);

  ngOnInit(): void {
    this.store.load();
  }

  protected retry(): void {
    this.store.load();
  }
}
