import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import {
  type BookletUploadPayload,
  EXAM_LIMITS,
  formatBinarySize,
} from '../../data-access/exams-contract.types';
import type {
  BookletSubmissionState,
  CaptureRosterState,
} from '../../data-access/exam-detail.store';

interface DraftPage {
  readonly key: string;
  readonly file: File;
  readonly sizeText: string;
}

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function bytesMatch(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) {
    return false;
  }
  return signature.every((value, idx) => bytes[idx] === value);
}

async function isValidJpegOrPng(file: File): Promise<boolean> {
  try {
    const buffer = await file.slice(0, 8).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const mime = file.type.trim().toLowerCase();
    if (bytesMatch(bytes, JPEG_SIGNATURE)) {
      return !mime || mime === 'image/jpeg';
    }
    if (bytesMatch(bytes, PNG_SIGNATURE)) {
      return !mime || mime === 'image/png';
    }
    return false;
  } catch {
    return false;
  }
}

@Component({
  selector: 'app-booklet-capture-panel',
  imports: [ReactiveFormsModule, QueryStateComponent],
  templateUrl: './booklet-capture-panel.component.html',
  styleUrl: './booklet-capture-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookletCapturePanelComponent {
  readonly sectionId = input.required<string>();
  readonly roster = input.required<CaptureRosterState>();
  readonly submissionState = input.required<BookletSubmissionState>();
  readonly preselectedEnrollment = input<string>('');

  readonly submit = output<BookletUploadPayload>();
  readonly retryRoster = output<void>();
  readonly checkBooklets = output<void>();
  readonly draftChange = output<void>();

  private readonly cameraInput =
    viewChild<ElementRef<HTMLInputElement>>('cameraInput');
  private readonly galleryInput =
    viewChild<ElementRef<HTMLInputElement>>('galleryInput');

  protected readonly enrollmentControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required],
  });

  protected readonly pages = signal<readonly DraftPage[]>([]);
  protected readonly noticeSelection = signal<string | null>(null);
  private sequencePage = 0;
  private lastPreselected = '';

  protected readonly totalBytes = computed(() =>
    this.pages().reduce((acc, item) => acc + item.file.size, 0),
  );

  protected readonly batchSummary = computed(() => {
    const count = this.pages().length;
    const total = formatBinarySize(this.totalBytes());
    return `${count} / ${EXAM_LIMITS.MAX_BOOKLET_PAGES} páginas · ${total} / 48 MiB`;
  });

  protected readonly pageLimitReached = computed(
    () => this.pages().length >= EXAM_LIMITS.MAX_BOOKLET_PAGES,
  );

  protected readonly submitting = computed(
    () => this.submissionState().type === 'submitting',
  );

  protected readonly linkRoster = computed(() => [
    '/paralelos',
    this.sectionId(),
  ]);

  constructor() {
    effect(() => {
      const state = this.roster();
      const preselected = this.preselectedEnrollment().trim();
      if (state.type !== 'loaded') {
        return;
      }
      const selected = this.enrollmentControl.value;
      if (
        selected &&
        !state.enrollments.some((item) => item.id === selected)
      ) {
        this.enrollmentControl.reset('');
      }

      if (
        preselected &&
        state.enrollments.some((item) => item.id === preselected) &&
        (!this.enrollmentControl.value ||
          preselected !== this.lastPreselected)
      ) {
        this.enrollmentControl.setValue(preselected);
        this.lastPreselected = preselected;
      }
    });

    effect(() => {
      if (this.submitting()) {
        this.enrollmentControl.disable({ emitEvent: false });
      } else {
        this.enrollmentControl.enable({ emitEvent: false });
      }
    });
  }

  protected onStudentChange(): void {
    this.lastPreselected = this.preselectedEnrollment().trim();
    this.noticeSelection.set(null);
    this.draftChange.emit();
  }

  protected openCamera(): void {
    const inputEl = this.cameraInput()?.nativeElement;
    if (inputEl && !this.submitting() && !this.pageLimitReached()) {
      inputEl.click();
    }
  }

  protected openGallery(): void {
    const inputEl = this.galleryInput()?.nativeElement;
    if (inputEl && !this.submitting() && !this.pageLimitReached()) {
      inputEl.click();
    }
  }

  protected async onPhotoSelection(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement | null;
    const files = inputEl?.files ? Array.from(inputEl.files) : [];
    if (inputEl) {
      inputEl.value = '';
    }
    if (files.length === 0 || this.submitting()) {
      return;
    }

    const current = [...this.pages()];
    let accumulatedBytes = this.totalBytes();
    const errors: string[] = [];
    let added = 0;

    for (const file of files) {
      if (current.length >= EXAM_LIMITS.MAX_BOOKLET_PAGES) {
        errors.push(
          `Se alcanzó el máximo de ${EXAM_LIMITS.MAX_BOOKLET_PAGES} páginas por cuadernillo.`,
        );
        break;
      }
      if (file.size === 0) {
        errors.push(`«${file.name}» está vacío.`);
        continue;
      }
      if (file.size > EXAM_LIMITS.MAX_BOOKLET_PHOTO_BYTES) {
        errors.push(`«${file.name}» supera el límite de 8 MiB por foto.`);
        continue;
      }
      if (
        accumulatedBytes + file.size >
        EXAM_LIMITS.MAX_BOOKLET_BATCH_BYTES
      ) {
        errors.push(
          `«${file.name}» excede el límite total de 48 MiB del lote.`,
        );
        continue;
      }
      const isValid = await isValidJpegOrPng(file);
      if (!isValid) {
        errors.push(
          `«${file.name}» no es JPG ni PNG (HEIC/WebP no admitidos; en iPhone usa Cámara > Formatos > Más compatible o exporta como JPG).`,
        );
        continue;
      }

      this.sequencePage += 1;
      current.push({
        key: `pag-${this.sequencePage}`,
        file,
        sizeText: formatBinarySize(file.size),
      });
      accumulatedBytes += file.size;
      added += 1;
    }

    if (this.submitting()) {
      return;
    }
    if (added > 0) {
      this.pages.set(current);
      this.draftChange.emit();
    }
    this.noticeSelection.set(errors.length > 0 ? errors.join(' ') : null);
  }

  protected movePage(index: number, offset: -1 | 1): void {
    const destination = index + offset;
    const list = [...this.pages()];
    if (
      this.submitting() ||
      index < 0 ||
      destination < 0 ||
      destination >= list.length
    ) {
      return;
    }
    const [moved] = list.splice(index, 1);
    list.splice(destination, 0, moved);
    this.pages.set(list);
    this.noticeSelection.set(null);
    this.draftChange.emit();
  }

  protected removePage(index: number): void {
    if (this.submitting()) {
      return;
    }
    const list = this.pages().filter((_, idx) => idx !== index);
    this.pages.set(list);
    this.noticeSelection.set(null);
    this.draftChange.emit();
  }

  protected submitBooklet(event?: Event): void {
    event?.preventDefault();
    if (this.submitting()) {
      return;
    }

    const rosterState = this.roster();
    this.enrollmentControl.markAsTouched();
    const enrollmentId = this.enrollmentControl.value;

    if (
      rosterState.type !== 'loaded' ||
      !rosterState.enrollments.some((item) => item.id === enrollmentId)
    ) {
      this.enrollmentControl.reset('');
      this.enrollmentControl.markAsTouched();
      return;
    }

    const pageList = this.pages();
    if (pageList.length === 0) {
      this.noticeSelection.set(
        'Agrega al menos una fotografía JPG o PNG antes de enviar el cuadernillo.',
      );
      return;
    }

    this.noticeSelection.set(null);
    this.submit.emit({
      enrollmentId,
      pages: pageList.map((item) => item.file),
    });
  }

  protected showErrorStudent(): boolean {
    return (
      this.enrollmentControl.invalid &&
      (this.enrollmentControl.touched || this.enrollmentControl.dirty)
    );
  }
}
