import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SemesterLabelPipe } from '../../../../shared/pipes/semester-label.pipe';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { NewSectionStore } from '../../data-access/new-section.store';

interface SubjectLevelOption {
  readonly value: string;
  readonly label: string;
}

const LEVEL_OPTIONS: readonly SubjectLevelOption[] = [
  { value: '', label: 'Sin nivel' },
  { value: 'I', label: 'I' },
  { value: 'II', label: 'II' },
  { value: 'III', label: 'III' },
  { value: 'IV', label: 'IV' },
  { value: 'V', label: 'V' },
];

const SECTION_NUMBERS: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
const SUBJECT_NAME_MAXIMUM_LENGTH = 200;
const SUBJECT_NAME_CHARACTERS = /^\p{L}+(?: \p{L}+)*$/u;
const STRICT_ROMAN_NUMERAL_REGEX =
  /^(?=[MDCLXVI])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/i;
const ALLOWED_ROMAN_LEVELS = new Set(['I', 'II', 'III', 'IV', 'V']);

function normalizeText(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ');
}

function composeSubjectName(rawBase: string, rawLevel: string): string {
  const base = normalizeText(rawBase);
  const level = rawLevel.trim();
  if (!base) {
    return '';
  }
  return level ? `${base} ${level}` : base;
}

function lettersOnlyNameValidator(
  control: AbstractControl<string>,
): ValidationErrors | null {
  const clean = normalizeText(control.value);
  if (!clean) {
    return { required: true };
  }
  if (!SUBJECT_NAME_CHARACTERS.test(clean)) {
    return { lettersOnly: true };
  }
  const tokens = clean.split(' ');
  const lastToken = tokens[tokens.length - 1];
  if (
    tokens.length > 1 &&
    STRICT_ROMAN_NUMERAL_REGEX.test(lastToken) &&
    !ALLOWED_ROMAN_LEVELS.has(lastToken.toUpperCase())
  ) {
    return { invalidRomanNumeral: true };
  }
  return null;
}

function composedNameLengthValidator(
  group: AbstractControl,
): ValidationErrors | null {
  const base = String(group.get('subjectBaseName')?.value ?? '');
  const level = String(group.get('subjectLevel')?.value ?? '');
  return composeSubjectName(base, level).length > SUBJECT_NAME_MAXIMUM_LENGTH
    ? { longComposedName: true }
    : null;
}

@Component({
  selector: 'app-new-section-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    QueryStateComponent,
    SemesterLabelPipe,
  ],
  providers: [NewSectionStore],
  templateUrl: './new-section-page.component.html',
  styleUrl: './new-section-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewSectionPageComponent implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly store = inject(NewSectionStore);

  protected readonly levelOptions = LEVEL_OPTIONS;
  protected readonly sectionNumbers = SECTION_NUMBERS;

  protected readonly form = this.fb.group(
    {
      subjectPrefix: [
        '',
        [Validators.required, Validators.pattern(/^[A-Za-z]{3}$/)],
      ],
      subjectNumber: [
        '',
        [Validators.required, Validators.pattern(/^\d{3}$/)],
      ],
      subjectBaseName: ['', [lettersOnlyNameValidator]],
      subjectLevel: [''],
      semesterId: ['', [Validators.required]],
      sectionNumber: [
        '',
        [Validators.required, Validators.pattern(/^[1-7]$/)],
      ],
    },
    { validators: [composedNameLengthValidator] },
  );

  private readonly tickView = signal(0);
  private preselectedSemester = false;

  protected readonly composedCode = computed(() => {
    this.tickView();
    const prefix = this.form.controls.subjectPrefix.value
      .trim()
      .toUpperCase();
    const number = this.form.controls.subjectNumber.value.trim();
    if (!prefix && !number) {
      return '';
    }
    return `${prefix || '___'}-${number || '___'}`;
  });

  protected readonly composedName = computed(() => {
    this.tickView();
    return composeSubjectName(
      this.form.controls.subjectBaseName.value,
      this.form.controls.subjectLevel.value,
    );
  });

  constructor() {
    effect(() => {
      const state = this.store.semesters();
      if (state.type !== 'loaded') {
        return;
      }
      const selected = this.form.controls.semesterId.value;
      if (
        selected &&
        !state.semesters.some((semester) => semester.id === selected)
      ) {
        this.form.controls.semesterId.reset('');
        return;
      }
      if (!selected && !this.preselectedSemester) {
        const current = state.semesters.find((semester) => semester.vigente);
        if (current) {
          this.form.controls.semesterId.setValue(current.id);
        }
        this.preselectedSemester = true;
      }
    });
  }

  ngOnInit(): void {
    this.store.loadSemesters();
  }

  protected retrySemesters(): void {
    this.store.loadSemesters();
  }

  protected onPrefixInput(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    if (inputEl) {
      const clean = inputEl.value
        .replace(/[^A-Za-z]/g, '')
        .toUpperCase()
        .slice(0, 3);
      if (clean !== inputEl.value) {
        this.form.controls.subjectPrefix.setValue(clean);
      }
    }
    this.onFieldEdit();
  }

  protected onCodeNumberInput(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    if (inputEl) {
      const clean = inputEl.value.replace(/\D/g, '').slice(0, 3);
      if (clean !== inputEl.value) {
        this.form.controls.subjectNumber.setValue(clean);
      }
    }
    this.onFieldEdit();
  }

  protected onFieldEdit(): void {
    this.tickView.update((n) => n + 1);
    this.store.clearSubmissionError();
  }

  protected submit(): void {
    if (this.store.submission().type === 'submitting') {
      return;
    }
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      return;
    }

    const values = this.form.getRawValue();
    const semesterState = this.store.semesters();
    if (
      semesterState.type !== 'loaded' ||
      !semesterState.semesters.some(
        (semester) => semester.id === values.semesterId,
      )
    ) {
      this.form.controls.semesterId.reset('');
      this.form.controls.semesterId.markAsTouched();
      return;
    }

    const code = `${values.subjectPrefix.trim().toUpperCase()}-${values.subjectNumber.trim()}`;
    const name = composeSubjectName(
      values.subjectBaseName,
      values.subjectLevel,
    );
    const designation = `Paralelo ${values.sectionNumber}`;

    this.store.register({
      materia: { codigo: code, nombre: name },
      semestreId: values.semesterId,
      designacion: designation,
    });
  }

  protected showComposedNameError(): boolean {
    const base = this.form.controls.subjectBaseName;
    const level = this.form.controls.subjectLevel;
    return (
      this.form.hasError('longComposedName') &&
      (base.touched || base.dirty || level.touched || level.dirty)
    );
  }

  protected showFieldError(
    nameField:
      | 'subjectPrefix'
      | 'subjectNumber'
      | 'subjectBaseName'
      | 'semesterId'
      | 'sectionNumber',
  ): boolean {
    const control = this.form.controls[nameField];
    return control.invalid && (control.touched || control.dirty);
  }
}
