import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  AbstractControl,
  FormControl,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import type { ElementoFase1 as Phase1Element } from '../../../../core/contracts/openapi.generated';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import {
  SectionElementsStore,
  MAX_COMPETENCY_ELEMENTS,
  MIN_COMPETENCY_ELEMENTS,
} from '../../data-access/section-elements.store';

interface SlotDraft {
  readonly id: number;
  readonly control: FormControl<string>;
}

type ElementSlotView =
  | {
      readonly type: 'registered';
      readonly key: string;
      readonly number: number;
      readonly element: Phase1Element;
    }
  | {
      readonly type: 'available';
      readonly key: string;
      readonly number: number;
      readonly draftId: number;
      readonly control: FormControl<string>;
      readonly placeholder: string;
    };

const ELEMENT_PLACEHOLDERS: readonly [string, string, string, string] = [
  'Ej. Límites y continuidad',
  'Ej. Derivadas y aplicaciones',
  'Ej. Integrales definidas',
  'Ej. Series y ecuaciones diferenciales',
];

function nonEmptyNameValidator(
  control: AbstractControl<string>,
): ValidationErrors | null {
  return control.value.trim().length > 0 ? null : { required: true };
}

function createControlSlot(): FormControl<string> {
  return new FormControl('', {
    nonNullable: true,
    validators: [nonEmptyNameValidator, Validators.maxLength(160)],
  });
}

function selectVisibleDrafts(
  drafts: readonly SlotDraft[],
  count: number,
): readonly SlotDraft[] {
  if (count <= 0) {
    return [];
  }
  if (drafts.length <= count) {
    return drafts;
  }

  const active = [...drafts];
  for (let i = active.length - 1; i >= 0 && active.length > count; i--) {
    if (active[i].control.value.trim().length === 0) {
      active.splice(i, 1);
    }
  }
  return active.slice(0, count);
}

@Component({
  selector: 'app-elements-panel',
  imports: [ReactiveFormsModule, QueryStateComponent],
  providers: [SectionElementsStore],
  templateUrl: './elements-panel.component.html',
  styleUrl: './elements-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ElementsPanelComponent {
  readonly sectionId = input.required<string>();

  protected readonly store = inject(SectionElementsStore);
  protected readonly minElements = MIN_COMPETENCY_ELEMENTS;
  protected readonly maximumElements = MAX_COMPETENCY_ELEMENTS;

  private nextDraftId = 1;
  private readonly targetSlots = signal<number>(MIN_COMPETENCY_ELEMENTS);
  private readonly drafts = signal<readonly SlotDraft[]>(
    this.createDraftBatch(MIN_COMPETENCY_ELEMENTS),
  );

  protected readonly totalVisibleSlots = computed(() =>
    Math.min(
      MAX_COMPETENCY_ELEMENTS,
      Math.max(this.targetSlots(), this.store.totalElements()),
    ),
  );

  protected readonly canEnableMore = computed(
    () => this.totalVisibleSlots() < MAX_COMPETENCY_ELEMENTS,
  );

  protected readonly canRemoveFourth = computed(
    () =>
      this.totalVisibleSlots() > MIN_COMPETENCY_ELEMENTS &&
      this.store.totalElements() <= MIN_COMPETENCY_ELEMENTS,
  );

  protected readonly slots = computed<readonly ElementSlotView[]>(() => {
    const state = this.store.state();
    if (state.type !== 'empty' && state.type !== 'loaded') {
      return [];
    }

    const elements = state.type === 'loaded' ? state.elements : [];
    const visibleLimit = this.totalVisibleSlots();
    const view: ElementSlotView[] = elements.map((element, index) => ({
      type: 'registered',
      key: `reg-${element.id}`,
      number: index + 1,
      element,
    }));

    const requiredAvailableSlots = Math.max(0, visibleLimit - elements.length);
    const visibleDrafts = selectVisibleDrafts(
      this.drafts(),
      requiredAvailableSlots,
    );

    visibleDrafts.forEach((draft, offset) => {
      const number = elements.length + offset + 1;
      view.push({
        type: 'available',
        key: `borrador-${draft.id}`,
        number,
        draftId: draft.id,
        control: draft.control,
        placeholder:
          ELEMENT_PLACEHOLDERS[number - 1] ?? ELEMENT_PLACEHOLDERS[3],
      });
    });

    return view;
  });

  constructor() {
    effect(() => {
      const id = this.sectionId();
      untracked(() => {
        this.targetSlots.set(MIN_COMPETENCY_ELEMENTS);
        this.drafts.set(
          this.createDraftBatch(MIN_COMPETENCY_ELEMENTS),
        );
      });
      this.store.load(id);
    });

    effect(() => {
      const requiredAvailableSlots = Math.max(
        0,
        this.totalVisibleSlots() - this.store.totalElements(),
      );
      untracked(() => {
        const current = this.drafts();
        if (current.length < requiredAvailableSlots) {
          this.drafts.set([
            ...current,
            ...this.createDraftBatch(
              requiredAvailableSlots - current.length,
            ),
          ]);
        }
      });
    });

    effect(() => {
      const creationState = this.store.creation();
      if (creationState.type !== 'saved' || creationState.draftId === null) {
        return;
      }
      const confirmedDraftId = creationState.draftId;
      untracked(() => {
        const current = this.drafts();
        const target = current.find((b) => b.id === confirmedDraftId);
        if (!target || target.control.value !== creationState.submittedValue) {
          return;
        }
        const remaining = current.filter((b) => b.id !== confirmedDraftId);
        const requiredAvailableSlots = Math.max(
          0,
          this.totalVisibleSlots() - this.store.totalElements(),
        );
        const missing = Math.max(0, requiredAvailableSlots - remaining.length);
        this.drafts.set([
          ...remaining,
          ...this.createDraftBatch(missing),
        ]);
      });
    });
  }

  protected enableFourthElement(): void {
    this.targetSlots.set(MAX_COMPETENCY_ELEMENTS);
  }

  protected removeFourthElement(): void {
    this.targetSlots.set(MIN_COMPETENCY_ELEMENTS);
    const targetAvailableSlots = Math.max(
      0,
      MIN_COMPETENCY_ELEMENTS - this.store.totalElements(),
    );
    const current = this.drafts();
    if (current.length > targetAvailableSlots) {
      this.drafts.set(current.slice(0, targetAvailableSlots));
    }
    this.store.clearStateCreation();
  }

  protected retry(): void {
    this.store.retry();
  }

  protected onInput(): void {
    this.store.clearStateCreation();
  }

  protected add(event: Event, draftId: number): void {
    event.preventDefault();
    if (
      this.store.creation().type === 'saving' ||
      this.store.deletingId() !== null ||
      this.store.atCapacity()
    ) {
      return;
    }
    const draft = this.drafts().find((b) => b.id === draftId);
    if (!draft) {
      return;
    }
    draft.control.markAsTouched();
    if (draft.control.invalid) {
      return;
    }
    this.store.add(draft.id, draft.control.value);
  }

  protected delete(element: Phase1Element): void {
    this.store.delete(element);
  }

  protected showErrorSlot(control: FormControl<string>): boolean {
    return control.invalid && (control.touched || control.dirty);
  }

  private createDraftBatch(count: number): readonly SlotDraft[] {
    return Array.from({ length: count }, () => ({
      id: this.nextDraftId++,
      control: createControlSlot(),
    }));
  }
}
