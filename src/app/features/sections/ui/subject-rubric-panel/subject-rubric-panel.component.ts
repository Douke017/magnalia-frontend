import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import type {
  EditableRubricCriterion,
  RubricCriterionFieldPatch,
  RubricHistory,
  SubjectRubricLoadState,
  SubjectRubricPreviewState,
  SubjectRubricSaveState,
} from '../../data-access/subject-rubric.types';

export interface CriterionPatchEvent {
  readonly draftKey: string;
  readonly patch: RubricCriterionFieldPatch;
}

@Component({
  selector: 'app-subject-rubric-panel',
  imports: [DatePipe, QueryStateComponent],
  templateUrl: './subject-rubric-panel.component.html',
  styleUrl: './subject-rubric-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SubjectRubricPanelComponent {
  readonly state = input.required<SubjectRubricLoadState>();
  readonly drafts = input.required<readonly EditableRubricCriterion[]>();
  readonly preview = input.required<SubjectRubricPreviewState>();
  readonly save = input.required<SubjectRubricSaveState>();
  readonly activeCount = input.required<number>();
  readonly validationError = input.required<string | null>();
  readonly hasDirtyChanges = input.required<boolean>();

  readonly history = input<RubricHistory>({ type: 'closed' });
  readonly toggleHistory = output<void>();
  readonly restoreDraft = output<string>();
  readonly retry = output<void>();
  readonly addCriterion = output<void>();
  readonly patchCriterion = output<CriterionPatchEvent>();
  readonly removeCriterion = output<string>();
  readonly resetDrafts = output<void>();
  readonly requestPreview = output<void>();
  readonly closePreview = output<void>();
  readonly confirmSave = output<void>();

  protected readonly saving = computed(() => this.save().type === 'saving');

  protected readonly hasActiveSpecificCriteria = computed(() =>
    this.drafts().some(
      (item) =>
        item.activo && item.grupoCodigo.trim().toUpperCase() !== 'GENERAL',
    ),
  );

  protected isGeneralScope(groupCode: string): boolean {
    return groupCode.trim().toUpperCase() === 'GENERAL';
  }

  protected readonly canRemove = computed(
    () => !this.saving() && this.drafts().length > 1,
  );

  protected readonly canRequestPreview = computed(
    () =>
      !this.saving() &&
      this.hasDirtyChanges() &&
      this.validationError() === null &&
      this.preview().type !== 'loading',
  );

  protected onNameInput(draftKey: string, value: string): void {
    this.patchCriterion.emit({
      draftKey,
      patch: { nombre: value },
    });
  }

  protected onDescriptionInput(draftKey: string, value: string): void {
    this.patchCriterion.emit({
      draftKey,
      patch: { descripcion: value },
    });
  }

  protected onActiveToggle(draftKey: string, checked: boolean): void {
    this.patchCriterion.emit({
      draftKey,
      patch: { activo: checked },
    });
  }
}
