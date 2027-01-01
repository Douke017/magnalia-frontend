import { LocalVisionService } from '../../data-access/local-vision.service';
import { qualityMessage } from '../../data-access/vision-regions';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  linkedSignal,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  bookletEvidence,
  normalizeQuery,
  type PageIdentity,
} from '../../data-access/photo-identity';
import { BookletCameraComponent } from './booklet-camera.component';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import {
  ImagePreprocessingService,
  type ProtectedPage,
} from '../../data-access/image-preprocessing.service';
import { BookletPrivacyComponent } from './booklet-privacy.component';
import { PageReviewComponent } from './page-review.component';
import {
  type BookletUploadPayload,
  EXAM_LIMITS,
  formatBinarySize,
} from '../../data-access/exams-contract.types';
import type {
  BookletSubmissionState,
  CaptureRosterState,
} from '../../data-access/exam-detail.store';

export interface LocalProgress {
  readonly total: number;
  readonly ready: number;
  readonly failed: number;
  readonly busy: boolean;
}
interface DraftPage {
  readonly key: string;
  readonly identity: PageIdentity;
  readonly source: File;
  readonly prepared?: ProtectedPage;
  readonly headerReviewed?: boolean;
  readonly failed?: boolean;
  readonly sizeText: string;
  readonly previewUrl: string | null;
  readonly headerState?: 'loaded' | 'failed';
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
  imports: [
    QueryStateComponent,
    BookletCameraComponent,
    PageReviewComponent,
    BookletPrivacyComponent,
  ],
  templateUrl: './booklet-capture-panel.component.html',
  styleUrl: './booklet-capture-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookletCapturePanelComponent {
  readonly captureActive = input(false);
  protected readonly vision = inject(LocalVisionService);
  protected readonly qualityMessage = qualityMessage;
  private readonly evidence = computed(() =>
    bookletEvidence(this.pages().map((page) => page.prepared ?? page)),
  );
  protected readonly conflictingPages = computed(() => this.evidence().conflicts.join(', '));
  protected readonly supportingPages = computed(() => this.evidence().supportingPages);
  readonly sectionId = input.required<string>();
  readonly roster = input.required<CaptureRosterState>();
  readonly submissionState = input.required<BookletSubmissionState>();
  readonly examId = input.required<string>();
  readonly weightsBlockedReason = input<string | null>(null);
  private readonly reviewer = viewChild.required(PageReviewComponent);

  private readonly processor = inject(ImagePreprocessingService);
  private active?: AbortController;
  readonly localProgress = output<LocalProgress>();
  readonly submitBookletRequest = output<BookletUploadPayload>();
  readonly retryRoster = output<void>();
  readonly checkBooklets = output<void>();
  readonly draftChange = output<void>();
  readonly goToWeights = output<void>();

  private readonly destroyRef = inject(DestroyRef);
  private readonly cameraButton = viewChild<ElementRef<HTMLButtonElement>>('cameraButton');

  private readonly camera = viewChild(BookletCameraComponent);
  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');
  private readonly privacy = viewChild(BookletPrivacyComponent);
  protected readonly cameraOpen = signal(false);
  protected readonly validatingPhotos = signal(false);
  private readonly galleryInput = viewChild<ElementRef<HTMLInputElement>>('galleryInput');

  protected readonly pages = signal<readonly DraftPage[]>([]);
  private readonly selection = signal<{ id: string; automatic: boolean } | null>(null);
  protected readonly query = signal('');
  protected readonly searching = signal(false);
  protected readonly activeOption = signal(-1);
  protected readonly students = computed(() => {
    const state = this.roster();
    return state.type === 'loaded' ? state.enrollments : [];
  });
  protected readonly chosen = computed(() =>
    this.students().find((e) => e.id === this.selection()?.id),
  );
  protected readonly automatic = computed(() => this.selection()?.automatic === true);
  protected readonly ambiguous = computed(() => this.evidence().identity.kind === 'ambiguous');
  protected readonly studentHint = computed(() => {
    if (this.ambiguous() || this.chosen() || this.busy()) return undefined;
    const id = this.evidence().suggestion;
    return id ? this.students().find((student) => student.id === id) : undefined;
  });

  protected readonly options = computed(() => {
    const terms = normalizeQuery(this.query()).split(/\s+/u);
    const hint = this.studentHint();
    const list = this.students();
    const ordered =
      hint && !this.query().trim() ? [hint, ...list.filter((s) => s.id !== hint.id)] : list;
    return ordered
      .filter((student) => {
        const text = normalizeQuery(student.nombre + ' ' + student.correo);
        return terms.every((word) => text.includes(word));
      })
      .slice(0, 12);
  });
  protected readonly progress = computed<LocalProgress>(() => {
    const pages = this.pages();
    return {
      total: pages.length,
      ready: pages.filter((p) => p.prepared).length,
      failed: pages.filter((p) => p.failed).length,
      busy: this.validatingPhotos(),
    };
  });
  protected readonly headersReady = computed(
    () =>
      this.pages().length > 0 &&
      this.pages().every(
        (p) =>
          p.headerState === 'loaded' &&
          !p.prepared?.exposedName &&
          (!p.prepared?.pendingNameReview || p.headerReviewed === true),
      ),
  );
  protected readonly privacyConfirmed = linkedSignal({
    source: () => ({ pages: this.pages(), enrollment: this.selection()?.id }),
    computation: () => false,
  });
  protected readonly conflictReviewed = linkedSignal({
    source: () => ({ pages: this.pages(), enrollment: this.selection()?.id }),
    computation: () => false,
  });
  private readonly conflictField = viewChild<ElementRef<HTMLInputElement>>('conflict');
  protected readonly conflictPending = computed(
    () => !!this.conflictingPages() && !this.conflictReviewed(),
  );
  protected readonly nextStep = computed(() => {
    if (!this.pages().length || this.weightsBlocked() || this.submitting()) return null;
    if (!this.chosen() || this.searching()) return 'student';
    if (!this.privacyConfirmed()) return 'privacy';
    return null;
  });

  protected goToStep(): void {
    if (this.busy()) return;
    if (this.nextStep() === 'student') {
      if (!this.searching()) this.search('');
      const field = this.nameField()?.nativeElement;
      field?.focus({ preventScroll: true });
      field?.scrollIntoView?.({ block: 'center' });
    } else if (this.conflictPending()) {
      const field = this.conflictField()?.nativeElement;
      field?.focus({ preventScroll: true });
      field?.scrollIntoView?.({ block: 'center' });
    } else if (this.nextStep() === 'privacy') {
      this.privacy()?.focusReview();
    }
  }

  protected readonly canConfirm = computed(() => {
    const { ready, total } = this.progress();
    return (
      total > 0 &&
      ready === total &&
      this.headersReady() &&
      this.privacyConfirmed() &&
      !this.conflictPending() &&
      !this.busy() &&
      !this.searching() &&
      !!this.chosen() &&
      this.totalBytes() <= EXAM_LIMITS.MAX_BOOKLET_BATCH_BYTES
    );
  });
  protected readonly noticeSelection = signal<string | null>(null);
  private sequencePage = 0;

  protected readonly totalBytes = computed(() =>
    this.pages().reduce((acc, item) => acc + (item.prepared?.file.size ?? 0), 0),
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

  protected readonly draftEnrollmentMissing = computed(
    () => !!this.selection() && !this.chosen() && this.roster().type === 'loaded',
  );
  protected readonly weightsBlocked = computed(() => Boolean(this.weightsBlockedReason()));
  protected readonly busy = computed(
    () =>
      this.weightsBlocked() || this.submitting() || this.validatingPhotos() || this.cameraOpen(),
  );
  protected readonly submissionBlocked = computed(
    () => !this.canConfirm() || this.submissionState().type === 'received',
  );
  protected readonly linkRoster = computed(() => ['/paralelos', this.sectionId()]);

  constructor() {
    effect(() => {
      if (this.captureActive()) untracked(() => this.vision.warmUp());
    });
    this.destroyRef.onDestroy(() => {
      this.vision.close();
      this.active?.abort();
      this.pages().forEach((p) => this.revokePreview(p));
    });
    effect(() => {
      const progress = this.progress();
      untracked(() => this.localProgress.emit(progress));
    });
    effect(() => {
      this.sectionId();
      this.examId();
      untracked(() => {
        this.active?.abort();
        this.validatingPhotos.set(false);
        this.pages().forEach((p) => this.revokePreview(p));
        this.pages.set([]);
        this.resetIdentity();
        this.noticeSelection.set(null);
        this.cameraOpen.set(false);
        this.reviewer().cancel();
      });
    });
  }

  private resetIdentity(): void {
    this.selection.set(null);
    this.cancelSearch();
  }

  protected cancelSearch(): void {
    this.searching.set(false);
    this.query.set('');
    this.activeOption.set(-1);
  }

  protected search(value: string): void {
    if (this.busy()) return;
    this.searching.set(true);
    this.query.set(value);
    this.activeOption.set(-1);
  }

  protected choose(id: string): void {
    if (this.busy() || !this.pages().length || !this.options().some((student) => student.id === id))
      return;
    this.selection.set({ id, automatic: false });
    this.cancelSearch();
    this.draftChange.emit();
  }

  protected navigate(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      const match = this.options()[this.activeOption()];
      if (this.searching() && match) this.choose(match.id);
      return;
    }
    if (event.key === 'Escape') {
      this.cancelSearch();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    this.searching.set(true);
    const n = this.options().length;
    if (!n) return;
    const index = this.activeOption();
    const next = event.key === 'ArrowDown' ? (index + 1) % n : index <= 0 ? n - 1 : index - 1;
    this.activeOption.set(next);
    requestAnimationFrame(() =>
      this.studentOptions()?.nativeElement.children[next]?.scrollIntoView?.({ block: 'nearest' }),
    );
  }
  private readonly studentOptions = viewChild<ElementRef<HTMLElement>>('studentOptions');

  // Re-evaluate only the evidence on the protected pages that are still present.
  private updatePages(next: readonly DraftPage[]): void {
    const previous = this.pages();
    const owner = this.selection();
    this.pages.set(next);
    if (!next.length) {
      this.resetIdentity();
      return;
    }
    const { identity } = this.evidence();
    if (owner) {
      const incompatible = next.some(
        (p) =>
          !previous.includes(p) &&
          (p.identity.kind === 'ambiguous' ||
            (p.identity.kind === 'unique' && p.identity.id !== owner.id)),
      );
      const replacedAll = !next.some((p) => previous.some((old) => old.key === p.key));
      if (
        replacedAll ||
        incompatible ||
        (owner.automatic && (identity.kind !== 'unique' || identity.id !== owner.id))
      ) {
        this.resetIdentity();
        this.searching.set(true);
      }
    } else if (
      !this.searching() &&
      identity.kind === 'unique' &&
      this.students().some((e) => e.id === identity.id)
    ) {
      this.selection.set({ id: identity.id, automatic: true });
    }
  }

  private canAddPhotos(replacing = false, fromCamera = false): boolean {
    return (
      this.cameraOpen() === fromCamera &&
      !this.weightsBlocked() &&
      !this.submitting() &&
      !this.validatingPhotos() &&
      !!this.students().length &&
      (replacing || !this.pageLimitReached())
    );
  }

  protected openCamera(): void {
    if (this.canAddPhotos()) {
      this.noticeSelection.set(null);
      this.cameraOpen.set(true);
    }
  }

  protected closeCamera(): void {
    this.cameraOpen.set(false);
    this.cameraButton()?.nativeElement.focus({ preventScroll: true });
  }

  protected async onCameraPhoto(photo: File): Promise<void> {
    const camera = this.camera();
    if (!camera || !this.canAddPhotos(false, true)) return;
    const previousCount = this.pages().length;
    await this.addPhotos([photo], undefined, true);
    if (!this.cameraOpen() || this.camera() !== camera || this.pages().length <= previousCount)
      return;
    if (this.pages().at(-1)?.failed) {
      this.noticeSelection.set(
        'La hoja necesita revisión. Termina la captura para reintentar la protección.',
      );
    }
    if (this.pageLimitReached()) this.closeCamera();
    else camera.retake();
  }

  protected openGallery(): void {
    if (this.cameraOpen()) this.closeCamera();
    const inputEl = this.galleryInput()?.nativeElement;
    if (inputEl && this.canAddPhotos()) {
      inputEl.click();
    }
  }

  protected async onPhotoSelection(event: Event, replacementKey?: string): Promise<void> {
    const inputEl = event.target as HTMLInputElement | null;
    const files = inputEl?.files ? Array.from(inputEl.files) : [];
    try {
      await this.addPhotos(files, replacementKey);
    } finally {
      if (inputEl) {
        inputEl.value = '';
      }
    }
  }

  private startTask(): AbortSignal {
    this.active?.abort();
    this.active = new AbortController();
    this.validatingPhotos.set(true);
    return this.active.signal;
  }

  private async addPhotos(
    files: readonly File[],
    replacementKey?: string,
    fromCamera = false,
  ): Promise<void> {
    const target = replacementKey ? this.pages().findIndex((p) => p.key === replacementKey) : -1;
    if (replacementKey && (target < 0 || files.length !== 1)) return;
    if (!files.length || !this.canAddPhotos(target >= 0, fromCamera)) return;
    const signal = this.startTask();
    const current = [...this.pages()];
    const errors: string[] = [];
    const slots: number[] = [];
    let bytes = current.reduce((sum, p, i) => sum + (i === target ? 0 : p.source.size), 0);
    try {
      for (const file of files) {
        if (target < 0 && current.length >= EXAM_LIMITS.MAX_BOOKLET_PAGES) {
          errors.push('Se alcanzó el límite de 10 hojas por cuadernillo.');
          break;
        }
        if (!file.size || file.size > EXAM_LIMITS.MAX_BOOKLET_PHOTO_BYTES) {
          errors.push(`«${file.name}» está vacío o supera el límite de 8 MiB por foto.`);
          continue;
        }
        if (bytes + file.size > EXAM_LIMITS.MAX_BOOKLET_BATCH_BYTES) {
          errors.push('La selección supera el límite de 48 MiB.');
          continue;
        }
        const valid = await isValidJpegOrPng(file);
        if (signal.aborted) return;
        if (!valid) {
          errors.push(`«${file.name}» no es JPG ni PNG (HEIC/WebP no admitidos).`);
          continue;
        }
        const index = target < 0 ? current.length : target;
        if (current[index]) this.revokePreview(current[index]);
        current[index] = {
          key: `pag-${++this.sequencePage}`,
          source: file,
          identity: { kind: 'unread' },
          previewUrl: null,
          sizeText: '',
        };
        slots.push(index);
        bytes += file.size;
      }
      this.noticeSelection.set(errors.join(' ') || null);
      if (!slots.length) return;
      this.draftChange.emit();
      this.updatePages(current);
      await this.prepareSlots(slots, signal);
    } finally {
      if (!signal.aborted) this.validatingPhotos.set(false);
    }
  }

  private previousStudentId(index: number): string | undefined {
    const id = this.chosen()?.id;
    if (!id || this.searching() || this.ambiguous()) return;
    const others = this.pages().filter((page, i) => i !== index && page.prepared);
    if (
      !others.length ||
      others.some((p) => {
        const hints = p.prepared?.studentHints;
        return hints?.length && !hints.includes(id);
      })
    )
      return;
    const { identity } = bookletEvidence(others.map((p) => p.prepared ?? p));
    if (identity.kind === 'unique') return identity.id === id ? id : undefined;
    return this.automatic() ? undefined : id;
  }

  // Decode and process just one page at a time to bound memory use on phones.
  private async prepareSlots(slots: readonly number[], signal: AbortSignal): Promise<void> {
    const roster = this.students();
    for (const index of slots) {
      if (signal.aborted) return;
      const entry = this.pages()[index];
      try {
        const prepared = await this.processor.preparePage(
          entry.source,
          roster,
          index + 1,
          signal,
          this.previousStudentId(index),
        );
        if (signal.aborted) return;
        this.storeCopy(index, prepared);
      } catch {
        if (signal.aborted) return;
        this.pages.update((items) =>
          items.map((p, i) => (i === index ? { ...entry, failed: true } : p)),
        );
      }
    }
  }

  private storeCopy(index: number, prepared: ProtectedPage): void {
    const list = [...this.pages()];
    const previous = list[index];
    if (
      prepared.file === previous.source ||
      !prepared.file.size ||
      prepared.file.size > EXAM_LIMITS.MAX_BOOKLET_PHOTO_BYTES ||
      this.totalBytes() - (previous.prepared?.file.size ?? 0) + prepared.file.size >
        EXAM_LIMITS.MAX_BOOKLET_BATCH_BYTES
    )
      throw new Error('Copia no válida para este lote.');
    const previewUrl = URL.createObjectURL(prepared.file);
    this.revokePreview(previous);
    list[index] = {
      ...previous,
      prepared,
      failed: false,
      headerState: undefined,
      headerReviewed: false,
      identity: prepared.identity,
      sizeText: formatBinarySize(prepared.file.size),
      previewUrl,
    };
    this.updatePages(list);
  }

  protected async retry(index: number): Promise<void> {
    const entry = this.pages()[index];
    if (this.busy() || !entry?.failed) return;
    const signal = this.startTask();
    this.draftChange.emit();
    this.pages.update((items) =>
      items.map((p, i) => (i === index ? { ...entry, failed: false } : p)),
    );
    try {
      await this.prepareSlots([index], signal);
    } finally {
      if (!signal.aborted) this.validatingPhotos.set(false);
    }
  }

  protected headerStatus(key: string, url: string, state: 'loaded' | 'failed'): void {
    const pages = this.pages();
    const page = pages.find((p) => p.key === key && p.previewUrl === url);
    if (!page || page.headerState === state) return;
    this.pages.set(pages.map((p) => (p === page ? { ...p, headerState: state } : p)));
  }

  protected reviewHeader(key: string, reviewed: boolean): void {
    if (this.busy()) return;
    this.pages.update((pages) =>
      pages.map((page) =>
        page.key === key &&
        page.prepared?.pendingNameReview &&
        !page.prepared.exposedName &&
        page.headerState === 'loaded'
          ? { ...page, headerReviewed: reviewed }
          : page,
      ),
    );
  }

  protected inspect(index: number): void {
    const page = this.pages()[index];
    if (this.busy() || !page?.previewUrl) return;
    this.reviewer().inspect(page.previewUrl, index + 1);
  }

  protected async edit(index: number): Promise<void> {
    const entry = this.pages()[index];
    if (this.busy() || !entry?.prepared) return;
    this.privacyConfirmed.set(false);
    const signal = this.startTask();
    try {
      const edited = await this.reviewer().review(
        entry.source,
        this.students(),
        index + 1,
        entry.prepared,
        this.previousStudentId(index),
      );
      if (!edited || signal.aborted) return;
      this.draftChange.emit();
      this.storeCopy(index, edited);
    } catch {
      if (signal.aborted) return;
      this.draftChange.emit();
      this.noticeSelection.set(
        'No se guardó la edición. Revisa la copia anterior o sustituye esta hoja.',
      );
    } finally {
      if (!signal.aborted) this.validatingPhotos.set(false);
    }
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
    this.updatePages(list);
    this.noticeSelection.set(null);
    this.draftChange.emit();
  }

  protected submitBooklet(): void {
    if (this.submissionBlocked()) {
      return;
    }

    const enrollmentId = this.chosen()?.id;
    if (!enrollmentId) return;
    const pages: File[] = [];
    for (const page of this.pages()) {
      if (!page.prepared || page.failed || page.prepared.file === page.source) return;
      pages.push(page.prepared.file);
    }
    this.noticeSelection.set(null);
    this.submitBookletRequest.emit({ enrollmentId, pages, completePages: true });
  }

  private revokePreview(page: DraftPage): void {
    if (page.previewUrl) URL.revokeObjectURL(page.previewUrl);
  }
}
