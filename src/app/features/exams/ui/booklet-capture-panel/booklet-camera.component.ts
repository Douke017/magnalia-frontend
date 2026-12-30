import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { assessQuality, grayscale, qualityMessage } from '../../data-access/vision-regions';

interface FocusCapableCapabilities {
  readonly focusMode?: readonly string[];
}

interface FocusConstraintSet extends MediaTrackConstraintSet {
  readonly focusMode?: string;
}

const GUIDE_FRAME_SCALE = 0.92;

const CAMERA_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  facingMode: { ideal: 'environment' },
  width: { ideal: 2560 },
  height: { ideal: 1920 },
};

@Component({
  selector: 'app-booklet-camera',
  templateUrl: './booklet-camera.component.html',
  styleUrl: './booklet-camera.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookletCameraComponent {
  readonly count = input(0);
  readonly full = input(false);
  readonly preparing = input(false);
  readonly notice = input<string | null>(null);
  readonly photo = output<File>();
  readonly close = output<void>();
  readonly attach = output<void>();
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly destroyRef = inject(DestroyRef);
  private stream: MediaStream | null = null;
  private image: Blob | null = null;
  protected readonly qualityHint = signal('');
  protected readonly ratio = signal(1);
  protected readonly previewUrl = signal('');
  protected readonly state = signal<'opening' | 'live' | 'taking' | 'review' | 'failed'>('opening');
  protected readonly message = signal('');

  constructor() {
    afterNextRender(() => {
      this.dialog().nativeElement.showModal?.();
      this.heading().nativeElement.focus();
      void this.startPreview();
    });
    this.destroyRef.onDestroy(() => {
      this.dialog()?.nativeElement.close?.();
      this.stop();
      this.clearPhoto();
    });
  }

  private async startPreview(): Promise<void> {
    const devices = navigator.mediaDevices;
    if (!devices?.getUserMedia) {
      this.fail('La cámara no está disponible. Verifica que la aplicación se abra con HTTPS.');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await devices.getUserMedia({
          audio: false,
          video: CAMERA_VIDEO_CONSTRAINTS,
        });
      } catch (initialError) {
        const errorName =
          initialError instanceof DOMException || initialError instanceof Error
            ? initialError.name
            : '';
        if (errorName !== 'OverconstrainedError') {
          throw initialError;
        }
        stream = await devices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        });
      }
      if (this.destroyRef.destroyed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener('ended', () => this.previewFailed(), { once: true });
        this.enableContinuousFocus(track);
      });
      const video = this.video().nativeElement;
      video.srcObject = stream;
      await video.play();
    } catch (error) {
      if (this.destroyRef.destroyed) return;
      const name = error instanceof DOMException || error instanceof Error ? error.name : '';
      this.fail(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'El permiso de cámara fue denegado.'
          : name === 'NotFoundError'
            ? 'Este dispositivo no tiene una cámara disponible.'
            : 'No se pudo abrir la vista previa de la cámara.',
      );
    }
  }

  private enableContinuousFocus(track: MediaStreamTrack): void {
    const capabilities = track.getCapabilities?.() as FocusCapableCapabilities | undefined;
    if (!capabilities?.focusMode?.includes('continuous')) {
      return;
    }
    const focusConstraint: FocusConstraintSet = { focusMode: 'continuous' };
    void track.applyConstraints?.({ advanced: [focusConstraint] }).catch(() => undefined);
  }

  protected ready(): void {
    const { videoWidth, videoHeight } = this.video().nativeElement;
    if (!videoWidth || !videoHeight) return;
    this.ratio.set(videoWidth / videoHeight);
    if (this.state() === 'opening') {
      this.state.set('live');
    }
  }

  protected previewFailed(): void {
    if (this.destroyRef.destroyed || this.state() === 'failed') {
      return;
    }
    if (this.state() === 'review' && this.image) {
      this.stop();
      return;
    }
    this.fail('Se interrumpió la vista previa de la cámara.');
  }

  protected takePhoto(): void {
    if (this.state() !== 'live' || this.full() || this.preparing()) return;
    const video = this.video().nativeElement;
    const canvas = video.ownerDocument.createElement('canvas');
    if (!video.videoWidth || !video.videoHeight) {
      this.previewFailed();
      return;
    }
    const insetRatio = (1 - GUIDE_FRAME_SCALE) / 2;
    const cropX = Math.round(video.videoWidth * insetRatio);
    const cropY = Math.round(video.videoHeight * insetRatio);
    const cropWidth = Math.max(1, video.videoWidth - cropX * 2);
    const cropHeight = Math.max(1, video.videoHeight - cropY * 2);
    canvas.width = cropWidth;
    canvas.height = cropHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      this.previewFailed();
      return;
    }
    this.state.set('taking');
    try {
      context.drawImage(video, cropX, cropY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
      canvas.toBlob(
        (image) => {
          if (this.destroyRef.destroyed || this.state() !== 'taking') return;
          if (!image) {
            this.previewFailed();
            return;
          }
          // A failed advisory check must not discard a valid capture.
          try {
            this.qualityHint.set(this.inspectCapture(canvas));
          } catch {
            this.qualityHint.set('');
          }
          this.image = image;
          this.previewUrl.set(URL.createObjectURL(image));
          this.state.set('review');
        },
        'image/jpeg',
        0.94,
      );
    } catch {
      this.previewFailed();
    }
  }

  private inspectCapture(canvas: HTMLCanvasElement): string {
    // Bound work in the viewfinder. The worker checks the rectified page separately.
    if (typeof OffscreenCanvas === 'undefined') return '';
    const scale = Math.min(1, 480 / Math.max(canvas.width, canvas.height));
    const width = Math.max(1, Math.round(canvas.width * scale));
    const height = Math.max(1, Math.round(canvas.height * scale));
    const thumb = new OffscreenCanvas(width, height);
    const ctx = thumb.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(canvas, 0, 0, width, height);
    const warning = assessQuality(
      grayscale(ctx.getImageData(0, 0, width, height).data),
      width,
      height,
    );
    return warning ? qualityMessage[warning] : '';
  }

  retake(): void {
    this.clearPhoto();
    const hasActiveStream =
      this.stream !== null &&
      this.stream.getVideoTracks().some((track) => track.readyState !== 'ended');
    if (hasActiveStream) {
      this.state.set('live');
      return;
    }
    this.stop();
    this.state.set('opening');
    void this.startPreview();
  }

  protected usePhoto(): void {
    if (this.state() !== 'review' || !this.image || this.preparing() || this.full()) return;
    this.photo.emit(new File([this.image], 'captura.jpg', { type: 'image/jpeg' }));
  }

  private fail(message: string): void {
    this.state.set('failed');
    this.message.set(message);
    this.stop();
  }

  private stop(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  private clearPhoto(): void {
    if (this.previewUrl()) URL.revokeObjectURL(this.previewUrl());
    this.qualityHint.set('');
    this.previewUrl.set('');
    this.image = null;
  }
}
