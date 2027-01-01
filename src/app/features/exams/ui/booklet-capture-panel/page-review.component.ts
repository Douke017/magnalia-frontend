import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  PendingTasks,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  ImagePreprocessingService,
  type ProtectedPage,
  type PageSettings,
} from '../../data-access/image-preprocessing.service';
import {
  fullPage,
  rotateMask,
  paintRegions,
  type Point,
  type Mask,
  type Geometry,
  type ProcessedPhoto,
} from '../../data-access/image-preprocessing.cpu';
import { hasExposedName } from '../../data-access/vision-policy';
import type { Candidate, PageIdentity } from '../../data-access/photo-identity';

interface Review {
  readonly source: File;
  readonly roster: readonly Candidate[];
  readonly previousStudentId?: string;
  readonly index: number;
  readonly resolve: (result: ProtectedPage | null) => void;
}

type CropSide = 'top' | 'right' | 'bottom' | 'left';

const FULL_CROP_BOX: Mask = { left: 0, top: 0, right: 1, bottom: 1 };
const MIN_CROP_SPAN = 0.15;

function cornersFromRotatedCrop(box: Mask, turn: number): readonly Point[] {
  const baseQuad = [0, 1, 2, 3].map((i) => fullPage[(i + 4 - turn) % 4]!);
  const bilerp = (x: number, y: number): Point => {
    const [q0, q1, q2, q3] = baseQuad as [Point, Point, Point, Point];
    return {
      x: (1 - x) * (1 - y) * q0.x + x * (1 - y) * q1.x + x * y * q2.x + (1 - x) * y * q3.x,
      y: (1 - x) * (1 - y) * q0.y + x * (1 - y) * q1.y + x * y * q2.y + (1 - x) * y * q3.y,
    };
  };
  const rotated: readonly Point[] = [
    bilerp(box.left, box.top),
    bilerp(box.right, box.top),
    bilerp(box.right, box.bottom),
    bilerp(box.left, box.bottom),
  ];
  return [0, 1, 2, 3].map((k) => rotated[(k + turn) % 4]!);
}

@Component({
  selector: 'app-page-review',
  templateUrl: './page-review.component.html',
  styleUrl: './page-review.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageReviewComponent {
  private readonly service = inject(ImagePreprocessingService);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly paper = viewChild<ElementRef<HTMLElement>>('paper');
  private active?: AbortController;
  private image?: ProcessedPhoto;
  private preview?: ProtectedPage;
  private geometry: Geometry = { turn: 0, corners: null, contrast: true };
  private identity: PageIdentity = { kind: 'unread' };
  private nameRegions: readonly Mask[] = [];
  private possibleNameRegions: readonly Mask[] = [];
  private notes: Pick<
    PageSettings,
    'reader' | 'warning' | 'review' | 'studentHints' | 'corroboratingHint' | 'uncertainHeader'
  > = {};
  protected readonly suggestions = signal<readonly Mask[]>([]);
  private savedCropByTurn = FULL_CROP_BOX;
  private activeDragSide: CropSide | null = null;

  protected readonly inspection = signal<{ url: string; index: number } | null>(null);
  protected readonly job = signal<Review | null>(null);
  protected readonly stage = signal<'busy' | 'edit' | 'crop' | 'preview' | 'error'>('busy');
  protected readonly status = signal('');
  protected readonly url = signal('');
  protected readonly boxes = signal<readonly Mask[]>([]);
  protected readonly paintedBoxes = computed(() => paintRegions(this.boxes()));
  protected readonly pendingSuggestions = computed(() =>
    this.suggestions().filter((zone) => hasExposedName([zone], this.boxes())),
  );
  protected readonly points = signal<readonly Point[]>([]);
  protected readonly cropBox = signal<Mask>(FULL_CROP_BOX);
  protected readonly zoom = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.finish(null));
  }

  inspect(url: string, index: number): void {
    if (this.job() || this.inspection()) return;
    this.zoom.set(false);
    this.inspection.set({ url, index });
    this.dialog().nativeElement.showModal();
  }

  review(
    source: File,
    roster: readonly Candidate[],
    index: number,
    saved: ProtectedPage,
    previousStudentId?: string,
  ): Promise<ProtectedPage | null> {
    if (this.job() || this.inspection()) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.job.set({ source, roster, index, resolve, previousStudentId });
      this.geometry = { ...saved.geometry, contrast: true };
      this.restore(saved);
      this.savedCropByTurn = FULL_CROP_BOX;
      this.cropBox.set(FULL_CROP_BOX);
      this.zoom.set(false);
      try {
        this.dialog().nativeElement.showModal();
      } catch {
        this.finish(null);
        return;
      }
      void this.prepare();
    });
  }

  private restore(settings: PageSettings): void {
    const { reader, warning, review, identity, masks, suggestions } = settings;
    this.notes = {
      reader,
      warning,
      review,
      studentHints: settings.studentHints,
      corroboratingHint: settings.corroboratingHint,
      uncertainHeader: settings.uncertainHeader,
    };
    this.boxes.set(masks);
    this.identity = identity;
    this.nameRegions = settings.nameRegions ?? [];
    this.possibleNameRegions = settings.possibleNameRegions ?? [];
    this.suggestions.set(suggestions ?? []);
  }

  private display(blob?: Blob): void {
    if (this.url()) URL.revokeObjectURL(this.url());
    this.url.set(blob ? URL.createObjectURL(blob) : '');
  }

  private start(message: string): AbortSignal {
    this.active?.abort();
    this.active = new AbortController();
    this.stage.set('busy');
    this.status.set(message);
    this.display();
    this.points.set([]);
    this.preview = undefined;
    return this.active.signal;
  }

  protected async prepare(change: Partial<Geometry> = {}): Promise<void> {
    const job = this.job();
    if (!job) return;
    const old = this.geometry;
    const next: Geometry = { ...old, ...change, contrast: true };
    this.image = undefined;
    const signal = this.start('Ajustando la fotografía en el dispositivo…');
    const done = this.pendingTasks.add();
    try {
      const image = await this.service.process(
        { kind: 'prepare', blob: job.source, geometry: next },
        signal,
      );
      if (signal.aborted) return;
      if (next.corners !== old.corners) {
        this.status.set('Localizando zonas en el nuevo recorte…');
        const settings = await this.service.locate(
          image,
          next,
          job.roster,
          signal,
          job.previousStudentId,
        );
        if (signal.aborted) return;
        this.restore(settings);
      } else if (next.turn !== old.turn) {
        this.savedCropByTurn = rotateMask(this.savedCropByTurn);
        this.boxes.update((boxes) => boxes.map(rotateMask));
        this.nameRegions = this.nameRegions.map(rotateMask);
        this.possibleNameRegions = this.possibleNameRegions.map(rotateMask);
        this.suggestions.update((boxes) => boxes.map(rotateMask));
      }
      this.image = image;
      this.geometry = next;
      this.status.set('');
      this.display(image.blob);
      this.stage.set('edit');
    } catch {
      if (!signal.aborted) this.fail();
    } finally {
      done();
    }
  }

  private fail(): void {
    this.stage.set('error');
    this.status.set(
      'La hoja sigue en tu dispositivo. Reintenta el procesamiento o toma otra foto.',
    );
  }

  protected rotate(): void {
    void this.prepare({ turn: (this.geometry.turn + 1) % 4 });
  }

  protected async openCrop(): Promise<void> {
    const job = this.job();
    if (!job) return;
    this.points.set([]);
    this.status.set('');
    this.cropBox.set(this.savedCropByTurn);

    if (this.image && this.geometry.corners === fullPage) {
      this.display(this.image.blob);
      this.stage.set('crop');
      return;
    }

    const signal = this.start('Preparando bordes de la imagen…');
    const done = this.pendingTasks.add();
    try {
      const fullSheet = await this.service.process(
        {
          kind: 'prepare',
          blob: job.source,
          geometry: { corners: fullPage, turn: this.geometry.turn, contrast: true },
        },
        signal,
      );
      if (signal.aborted) return;
      this.status.set('');
      this.display(fullSheet.blob);
      this.stage.set('crop');
    } catch {
      if (!signal.aborted) this.fail();
    } finally {
      done();
    }
  }

  protected resetCropBox(): void {
    this.cropBox.set(FULL_CROP_BOX);
  }

  protected applyCrop(): void {
    const box = this.cropBox();
    this.savedCropByTurn = box;
    const isFull = box.left === 0 && box.top === 0 && box.right === 1 && box.bottom === 1;
    const corners = isFull ? fullPage : cornersFromRotatedCrop(box, this.geometry.turn);
    void this.prepare({ corners });
  }

  private updateSide(side: CropSide, value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.cropBox.update((box) => {
      switch (side) {
        case 'top':
          return { ...box, top: Math.min(clamped, box.bottom - MIN_CROP_SPAN) };
        case 'bottom':
          return { ...box, bottom: Math.max(clamped, box.top + MIN_CROP_SPAN) };
        case 'left':
          return { ...box, left: Math.min(clamped, box.right - MIN_CROP_SPAN) };
        case 'right':
          return { ...box, right: Math.max(clamped, box.left + MIN_CROP_SPAN) };
      }
    });
  }

  protected startSideDrag(event: PointerEvent, side: CropSide): void {
    if (event.button !== 0) return;
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    this.activeDragSide = side;
  }

  protected moveSideDrag(event: PointerEvent, side: CropSide): void {
    const target = event.currentTarget as HTMLElement;
    if (this.activeDragSide !== side || !target.hasPointerCapture(event.pointerId)) return;
    const point = this.location(event, true);
    if (!point) return;
    this.updateSide(side, side === 'top' || side === 'bottom' ? point.y : point.x);
  }

  protected endSideDrag(): void {
    this.activeDragSide = null;
  }

  protected nudgeSide(event: KeyboardEvent, side: CropSide): void {
    const step = event.shiftKey ? 0.01 : 0.04;
    const box = this.cropBox();
    if (
      (side === 'top' || side === 'bottom') &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown')
    ) {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? step : -step;
      this.updateSide(side, (side === 'top' ? box.top : box.bottom) + delta);
    } else if (
      (side === 'left' || side === 'right') &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? step : -step;
      this.updateSide(side, (side === 'left' ? box.left : box.right) + delta);
    }
  }

  private location(event: MouseEvent, dragging = false): Point | null {
    const bounds = this.paper()?.nativeElement.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return null;
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    if (!dragging && (x < -22 || x > bounds.width + 22 || y < -22 || y > bounds.height + 22))
      return null;
    return {
      x: Math.max(0, Math.min(1, x / bounds.width)),
      y: Math.max(0, Math.min(1, y / bounds.height)),
    };
  }

  protected movePoint(event: PointerEvent, index: number): void {
    if (!(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) return;
    const point = this.location(event, true);
    if (point) this.points.update((points) => points.map((p, i) => (i === index ? point : p)));
  }

  protected hideSuggestion(zone: Mask): void {
    if (
      this.stage() !== 'edit' ||
      this.points().length ||
      !this.pendingSuggestions().includes(zone)
    )
      return;
    this.status.set('');
    this.boxes.update((boxes) => [...boxes, zone]);
  }

  protected mark(event: MouseEvent): void {
    if (this.stage() !== 'edit') return;
    const pt = this.location(event);
    if (!pt) return;
    const points = [...this.points(), pt];
    this.status.set('');
    if (points.length === 1) {
      this.points.set(points);
      return;
    }
    this.points.set([]);
    const p = points[0]!;
    if (Math.abs(pt.x - p.x) < 0.003 || Math.abs(pt.y - p.y) < 0.003) {
      this.status.set('La zona es demasiado pequeña. Marca dos esquinas opuestas.');
      return;
    }
    this.boxes.update((list) => [
      ...list,
      {
        left: Math.min(pt.x, p.x),
        right: Math.max(pt.x, p.x),
        top: Math.min(pt.y, p.y),
        bottom: Math.max(pt.y, p.y),
      },
    ]);
  }

  protected undo(): void {
    if (this.points().length) this.points.update((p) => p.slice(0, -1));
    else this.boxes.update((list) => list.slice(0, -1));
  }

  protected async protect(): Promise<void> {
    const job = this.job(),
      image = this.image;
    if (!job || !image || this.stage() !== 'edit' || this.points().length) return;
    const signal = this.start('Preparando la copia protegida…');
    const settings: PageSettings = {
      ...this.notes,
      suggestions: this.suggestions(),
      nameRegions: this.nameRegions,
      possibleNameRegions: this.possibleNameRegions,
      geometry: this.geometry,
      identity: this.identity,
      masks: this.boxes(),
    };
    const done = this.pendingTasks.add();
    try {
      const prepared = await this.service.protect(image, settings, job.index, signal);
      if (signal.aborted) return;
      this.preview = prepared;
      this.display(prepared.file);
      this.stage.set('preview');
    } catch {
      if (!signal.aborted) this.fail();
    } finally {
      done();
    }
  }

  protected editAgain(): void {
    if (!this.image) return;
    this.preview = undefined;
    this.points.set([]);
    this.status.set('');
    this.display(this.image.blob);
    this.stage.set('edit');
  }

  protected accept(): void {
    if (this.stage() === 'preview' && this.preview) this.finish(this.preview);
  }

  cancel(): void {
    this.finish(null);
  }

  protected finish(result: null | ProtectedPage): void {
    if (this.inspection()) {
      this.inspection.set(null);
      this.dialog().nativeElement.close();
      return;
    }
    const job = this.job();
    if (!job) return;
    this.active?.abort();
    this.display();
    this.job.set(null);
    this.image = undefined;
    this.preview = undefined;
    this.boxes.set([]);
    this.notes = {};
    this.nameRegions = [];
    this.possibleNameRegions = [];
    this.suggestions.set([]);
    this.dialog()?.nativeElement.close?.();
    job.resolve(result);
    this.identity = { kind: 'unread' };
  }
}
