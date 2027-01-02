import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { StepRegion } from '../data-access/exams-contract.types';
import { centerStepRegion, projectStepRegion, stepFrameInset } from './step-region';

@Component({
  selector: 'app-exam-statement-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './exam-statement-dialog.component.html',
  styleUrl: './exam-statement-dialog.component.css',
})
export class ExamStatementDialogComponent {
  readonly url = input.required<string>();
  readonly isPdf = input.required<boolean>();
  readonly sheet = input<number>();
  readonly documentTitle = input('Enunciado original');
  readonly step = input<number>();
  readonly region = input<StepRegion | null>(null);
  readonly uncertain = input(false);
  readonly error = input<string | null>(null);
  readonly retry = output<void>();
  readonly dismissed = output<void>();
  protected readonly title = computed(() =>
    this.step()
      ? 'Hoja ' + this.sheet() + ' · Paso ' + this.step()
      : this.sheet()
        ? 'Fotografía · Hoja ' + this.sheet()
        : this.documentTitle(),
  );
  protected readonly quarterTurns = signal(0);
  protected readonly showFullSheet = signal(false);
  // Start small, localized steps closer up while keeping the surrounding writing in view.
  // Only the source box and full-sheet toggle should reset a manual zoom.
  protected readonly zoom = linkedSignal<number>(() => {
    const box = projectStepRegion(this.region());
    if (!box || this.showFullSheet() || box.heightPct > 20) return 100;
    if (box.widthPct <= 35) return 200;
    return box.widthPct <= 45 ? 150 : 100;
  });
  protected readonly naturalSize = signal<{ readonly width: number; readonly height: number } | null>(
    null,
  );
  private readonly marker = viewChild<ElementRef<HTMLElement>>('marker');
  protected readonly stepFrameInset = stepFrameInset;
  protected readonly projectedRegion = computed(() =>
    projectStepRegion(this.region(), this.quarterTurns()),
  );
  protected readonly sideways = computed(() => this.quarterTurns() % 2 === 1);
  protected readonly stageAspectRatio = computed(() => {
    if (!this.sideways()) return null;
    const size = this.naturalSize() ?? { width: 3, height: 4 };
    return `${size.height} / ${size.width}`;
  });
  protected readonly sidewaysWidthPct = computed(() => {
    const size = this.naturalSize() ?? { width: 3, height: 4 };
    return (size.width / size.height) * 100;
  });
  protected readonly sidewaysHeightPct = computed(() => {
    const size = this.naturalSize() ?? { width: 3, height: 4 };
    return (size.height / size.width) * 100;
  });
  protected readonly rotationDegrees = computed(() => this.quarterTurns() * 90);
  protected readonly page = signal(1);
  protected readonly count = signal(0);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly frame = viewChild.required<ElementRef<HTMLElement>>('frame');
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly destroy = inject(DestroyRef);
  private task?: PDFDocumentLoadingTask;
  private pdf?: PDFDocumentProxy;
  private render?: RenderTask;

  constructor() {
    afterRenderEffect(() => {
      const marker = this.marker();
      const frame = this.frame();
      if (!marker || !frame || !this.naturalSize() || !this.projectedRegion()) return;
      // Recenter on zoom, but leave manual scrolling alone between changes.
      this.zoom();
      centerStepRegion(frame.nativeElement, marker.nativeElement);
    });
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      dialog.querySelector<HTMLButtonElement>('.close')?.focus({ preventScroll: true });
      if (this.isPdf()) void this.openPdf();
    });
    this.destroy.onDestroy(() => {
      this.render?.cancel();
      void this.task?.destroy().catch(() => undefined);
    });
  }

  private async openPdf(): Promise<void> {
    if (!this.url().startsWith('blob:')) {
      this.failed.set(true);
      return;
    }
    this.loading.set(true);
    try {
      const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
      if (this.destroy.destroyed) return;
      const assets = new URL('local/pdf/', this.dialog().nativeElement.ownerDocument.baseURI).href;
      GlobalWorkerOptions.workerSrc = assets + 'pdf.worker.min.mjs';
      this.task = getDocument({
        url: this.url(),
        wasmUrl: assets + 'wasm/',
        standardFontDataUrl: assets + 'fonts/',
        enableXfa: false,
      });
      this.pdf = await this.task.promise;
      if (this.destroy.destroyed) return;
      this.count.set(this.pdf.numPages);
      await this.draw(1);
    } catch {
      if (!this.destroy.destroyed) this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected async draw(number: number): Promise<void> {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas || !this.pdf || number < 1 || number > this.count()) return;
    this.loading.set(true);
    this.failed.set(false);
    try {
      const pdfPage = await this.pdf.getPage(number);
      if (this.destroy.destroyed) return;
      const original = pdfPage.getViewport({ scale: 1 });
      // One page at a time, with enough pixels to zoom and a cap on mobile memory.
      const scale = Math.min(
        2400 / original.width,
        3600 / original.height,
        Math.sqrt(6000000 / (original.width * original.height)),
      );
      const viewport = pdfPage.getViewport({ scale });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      this.render = pdfPage.render({ canvas, viewport });
      await this.render.promise;
      pdfPage.cleanup();
      if (this.destroy.destroyed) return;
      this.page.set(number);
      this.zoom.set(100);
      this.frame().nativeElement.scrollTop = 0;
      this.frame().nativeElement.scrollLeft = 0;
    } catch {
      if (!this.destroy.destroyed) this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected rotateSheet(): void {
    this.quarterTurns.update((turns) => (turns + 1) % 4);
  }

  protected toggleRegionMode(): void {
    this.showFullSheet.update((full) => !full);
  }

  protected onImageLoad(event: Event): void {
    const target = event.currentTarget;
    if (
      target instanceof HTMLImageElement &&
      target.naturalWidth > 0 &&
      target.naturalHeight > 0
    ) {
      this.naturalSize.set({
        width: target.naturalWidth,
        height: target.naturalHeight,
      });
    }
  }

  protected close(event?: Event): void {
    event?.preventDefault();
    this.dialog().nativeElement.close?.();
    this.dismissed.emit();
  }
}
