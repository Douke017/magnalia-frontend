import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { BookletCameraComponent } from './booklet-camera.component';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { materializeBrowserFile } from '../../../../shared/util/materialize-file';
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
  readonly previewUrl: string | null;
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
  imports: [ReactiveFormsModule, QueryStateComponent, BookletCameraComponent],
  templateUrl: './booklet-capture-panel.component.html',
  styleUrl: './booklet-capture-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookletCapturePanelComponent {
  readonly sectionId = input.required<string>();
  readonly roster = input.required<CaptureRosterState>();
  readonly submissionState = input.required<BookletSubmissionState>();
  readonly preselectedEnrollment = input<string>('');
  readonly weightsBlockedReason = input<string | null>(null);
  readonly preprocessPage = input<((file: File) => Promise<File>) | null>(null);

  readonly submit = output<BookletUploadPayload>();
  readonly retryRoster = output<void>();
  readonly checkBooklets = output<void>();
  readonly draftChange = output<void>();
  readonly goToWeights = output<void>();

  private readonly destroyRef = inject(DestroyRef);
  private readonly cameraButton = viewChild<ElementRef<HTMLButtonElement>>('cameraButton');
  private readonly studentSelect = viewChild<ElementRef<HTMLSelectElement>>('studentSelect');
  protected readonly cameraOpen = signal(false);
  protected readonly validatingPhotos = signal(false);
  private readonly galleryInput = viewChild<ElementRef<HTMLInputElement>>('galleryInput');

  protected readonly enrollmentControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required],
  });

  protected readonly pages = signal<readonly DraftPage[]>([]);
  protected readonly draftEnrollmentId = signal('');
  protected readonly pendingEnrollmentId = signal('');
  private galleryEnrollmentId = '';
  protected readonly completePages = signal(false);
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

  protected readonly submitting = computed(() => this.submissionState().type === 'submitting');

  protected readonly draftEnrollmentMissing = computed(() => {
    const enrollmentId = this.draftEnrollmentId();
    const state = this.roster();
    return (
      !!enrollmentId &&
      (state.type === 'empty' || (state.type === 'loaded' && !this.hasEnrollment(enrollmentId)))
    );
  });

  protected readonly pendingStudent = computed(() => {
    const state = this.roster();
    return state.type === 'loaded'
      ? state.enrollments.find(({ id }) => id === this.pendingEnrollmentId())
      : undefined;
  });

  protected readonly weightsBlocked = computed(() => Boolean(this.weightsBlockedReason()));

  protected readonly submissionBlocked = computed(
    () =>
      this.weightsBlocked() ||
      this.submitting() ||
      this.validatingPhotos() ||
      this.cameraOpen() ||
      !!this.pendingEnrollmentId() ||
      this.draftEnrollmentMissing(),
  );

  protected readonly linkRoster = computed(() => ['/paralelos', this.sectionId()]);

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.pages().forEach((page) => this.revokePreview(page));
    });
    effect(() => {
      const state = this.roster();
      const preselected = this.preselectedEnrollment().trim();
      if (
        state.type !== 'loaded' ||
        this.draftEnrollmentId() ||
        this.submitting() ||
        this.validatingPhotos() ||
        this.cameraOpen()
      ) {
        return;
      }
      const selected = this.enrollmentControl.value;
      if (selected && !state.enrollments.some((item) => item.id === selected)) {
        this.enrollmentControl.reset('');
        this.completePages.set(false);
      }

      if (
        preselected &&
        state.enrollments.some((item) => item.id === preselected) &&
        (!this.enrollmentControl.value || preselected !== this.lastPreselected)
      ) {
        this.enrollmentControl.setValue(preselected);
        this.completePages.set(false);
        this.lastPreselected = preselected;
      }
    });

    effect(() => {
      if (this.weightsBlocked() || this.submitting() || this.validatingPhotos() || this.cameraOpen()) {
        this.enrollmentControl.disable({ emitEvent: false });
      } else {
        this.enrollmentControl.enable({ emitEvent: false });
      }
    });
  }

  protected onStudentChange(enrollmentId: string): void {
    const owner = this.draftEnrollmentId();
    if (owner) {
      this.enrollmentControl.setValue(owner);
      if (
        enrollmentId !== owner &&
        this.hasEnrollment(enrollmentId) &&
        !this.submitting() &&
        !this.validatingPhotos() &&
        !this.cameraOpen()
      ) {
        this.pendingEnrollmentId.set(enrollmentId);
      }
      return;
    }
    this.setSelectedStudent(enrollmentId);
  }

  protected keepDraft(): void {
    this.pendingEnrollmentId.set('');
    this.studentSelect()?.nativeElement.focus();
  }

  protected discardDraftAndChangeStudent(): void {
    const student = this.pendingStudent();
    if (!student || this.submitting()) return;
    this.pages().forEach((page) => this.revokePreview(page));
    this.pages.set([]);
    this.draftEnrollmentId.set('');
    this.pendingEnrollmentId.set('');
    this.setSelectedStudent(student.id);
    this.studentSelect()?.nativeElement.focus();
  }

  private setSelectedStudent(enrollmentId: string): void {
    this.lastPreselected = this.preselectedEnrollment().trim();
    this.enrollmentControl.setValue(enrollmentId);
    this.completePages.set(false);
    this.noticeSelection.set(null);
    this.draftChange.emit();
  }

  private hasEnrollment(enrollmentId: string): boolean {
    const state = this.roster();
    return state.type === 'loaded' && state.enrollments.some(({ id }) => id === enrollmentId);
  }

  private canAddPhotos(enrollmentId: string): boolean {
    if (
      this.weightsBlocked() ||
      this.submitting() ||
      this.validatingPhotos() ||
      this.pendingEnrollmentId() ||
      this.pageLimitReached()
    ) {
      return false;
    }
    const owner = this.draftEnrollmentId();
    if (
      (!owner || owner === enrollmentId) &&
      this.hasEnrollment(enrollmentId) &&
      enrollmentId === this.enrollmentControl.value
    )
      return true;
    this.enrollmentControl.markAsTouched();
    this.noticeSelection.set('Selecciona al estudiante de estas fotos antes de agregarlas.');
    return false;
  }

  protected confirmCompletePages(checked: boolean): void {
    this.completePages.set(checked);
    this.draftChange.emit();
  }

  protected openCamera(): void {
    if (this.canAddPhotos(this.enrollmentControl.value)) {
      this.cameraOpen.set(true);
    }
  }

  protected closeCamera(): void {
    this.cameraOpen.set(false);
    this.cameraButton()?.nativeElement.focus({ preventScroll: true });
  }

  protected onCameraPhoto(photo: File): void {
    this.closeCamera();
    void this.addPhotos([
      new File([photo], `pagina-${this.sequencePage + 1}.jpg`, { type: photo.type }),
    ]);
  }

  protected openGallery(): void {
    if (this.cameraOpen()) this.closeCamera();
    const inputEl = this.galleryInput()?.nativeElement;
    const enrollmentId = this.enrollmentControl.value;
    if (inputEl && this.canAddPhotos(enrollmentId)) {
      this.galleryEnrollmentId = enrollmentId;
      inputEl.click();
    }
  }

  protected async onPhotoSelection(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement | null;
    const files = inputEl?.files ? Array.from(inputEl.files) : [];
    const enrollmentId = this.galleryEnrollmentId || this.enrollmentControl.value;
    this.cancelGallery();
    try {
      await this.addPhotos(files, enrollmentId);
    } finally {
      if (inputEl) {
        inputEl.value = '';
      }
    }
  }

  protected cancelGallery(): void {
    this.galleryEnrollmentId = '';
  }

  private async addPhotos(
    files: readonly File[],
    enrollmentId = this.enrollmentControl.value,
  ): Promise<void> {
    if (files.length === 0 || !this.canAddPhotos(enrollmentId)) {
      return;
    }

    this.validatingPhotos.set(true);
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
      if (accumulatedBytes + file.size > EXAM_LIMITS.MAX_BOOKLET_BATCH_BYTES) {
        errors.push(`«${file.name}» excede el límite total de 48 MiB del lote.`);
        continue;
      }
      const isValid = await isValidJpegOrPng(file);
      if (!isValid) {
        errors.push(
          `«${file.name}» no es JPG ni PNG (HEIC/WebP no admitidos; en iPhone usa Cámara > Formatos > Más compatible o exporta como JPG).`,
        );
        continue;
      }

      const preprocessor = this.preprocessPage();
      const stableFile = preprocessor
        ? await preprocessor(file)
        : await materializeBrowserFile(file);
      if (this.destroyRef.destroyed) return;
      this.sequencePage += 1;
      current.push({
        key: `pag-${this.sequencePage}`,
        file: stableFile,
        sizeText: formatBinarySize(stableFile.size),
        previewUrl: null,
      });
      accumulatedBytes += stableFile.size;
      added += 1;
    }

    this.validatingPhotos.set(false);
    if (this.destroyRef.destroyed || this.submitting()) return;
    if (!this.hasEnrollment(enrollmentId) || this.enrollmentControl.value !== enrollmentId) {
      this.noticeSelection.set('La selección del estudiante cambió. Vuelve a adjuntar las fotos.');
      return;
    }
    if (added > 0) {
      this.completePages.set(false);
      this.draftEnrollmentId.set(enrollmentId);
      this.pages.set(
        current.map((page) =>
          page.previewUrl || typeof URL.createObjectURL !== 'function'
            ? page
            : { ...page, previewUrl: URL.createObjectURL(page.file) },
        ),
      );
      this.draftChange.emit();
    }
    this.noticeSelection.set(errors.length > 0 ? errors.join(' ') : null);
  }

  protected movePage(index: number, offset: -1 | 1): void {
    const destination = index + offset;
    const list = [...this.pages()];
    if (
      this.submitting() ||
      this.validatingPhotos() ||
      index < 0 ||
      destination < 0 ||
      destination >= list.length
    ) {
      return;
    }
    const [moved] = list.splice(index, 1);
    list.splice(destination, 0, moved);
    this.pages.set(list);
    this.completePages.set(false);
    this.noticeSelection.set(null);
    this.draftChange.emit();
  }

  protected removePage(index: number): void {
    if (this.submitting() || this.validatingPhotos()) {
      return;
    }
    const page = this.pages()[index];
    if (page) this.revokePreview(page);
    const list = this.pages().filter((_, idx) => idx !== index);
    this.pages.set(list);
    if (!list.length) {
      this.draftEnrollmentId.set('');
      this.pendingEnrollmentId.set('');
    }
    this.completePages.set(false);
    this.noticeSelection.set(null);
    this.draftChange.emit();
  }

  protected submitBooklet(event?: Event): void {
    event?.preventDefault();
    if (this.submissionBlocked()) {
      return;
    }

    this.enrollmentControl.markAsTouched();
    const pageList = this.pages();
    const enrollmentId = this.draftEnrollmentId();
    if (pageList.length === 0) {
      if (!this.hasEnrollment(this.enrollmentControl.value)) return;
      this.noticeSelection.set(
        'Agrega al menos una fotografía JPG o PNG antes de enviar el cuadernillo.',
      );
      return;
    }
    if (!this.hasEnrollment(enrollmentId)) return;

    this.noticeSelection.set(null);
    this.submit.emit({
      enrollmentId,
      pages: pageList.map((item) => item.file),
      ...(this.completePages() ? { completePages: true } : {}),
    });
  }

  private revokePreview(page: DraftPage): void {
    if (page.previewUrl) URL.revokeObjectURL(page.previewUrl);
  }

  protected showErrorStudent(): boolean {
    return (
      this.enrollmentControl.invalid &&
      (this.enrollmentControl.touched || this.enrollmentControl.dirty)
    );
  }
}
