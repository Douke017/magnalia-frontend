import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';

@Component({
  selector: 'app-booklet-camera',
  templateUrl: './booklet-camera.component.html',
  styleUrl: './booklet-camera.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookletCameraComponent {
  readonly photo = output<File>();
  readonly close = output<void>();
  readonly attach = output<void>();
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly destroyRef = inject(DestroyRef);
  private stream: MediaStream | null = null;
  private image: Blob | null = null;
  protected readonly previewUrl = signal('');
  protected readonly state = signal<'opening' | 'live' | 'taking' | 'review' | 'failed'>('opening');
  protected readonly message = signal('');

  constructor() {
    afterNextRender(() => {
      this.heading().nativeElement.focus();
      void this.startPreview();
    });
    this.destroyRef.onDestroy(() => {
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
      const stream = await devices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' } },
      });
      if (this.destroyRef.destroyed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      stream
        .getVideoTracks()
        .forEach((track) =>
          track.addEventListener('ended', () => this.previewFailed(), { once: true }),
        );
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

  protected ready(): void {
    if (this.state() === 'opening' && this.video().nativeElement.videoWidth > 0) {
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
    if (this.state() !== 'live') return;
    const video = this.video().nativeElement;
    const canvas = video.ownerDocument.createElement('canvas');
    if (!video.videoWidth || !video.videoHeight) {
      this.previewFailed();
      return;
    }
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      this.previewFailed();
      return;
    }
    this.state.set('taking');
    try {
      context.drawImage(video, 0, 0);
      canvas.toBlob(
        (image) => {
          if (this.destroyRef.destroyed || this.state() !== 'taking') return;
          if (!image) {
            this.previewFailed();
            return;
          }
          this.image = image;
          this.previewUrl.set(URL.createObjectURL(image));
          this.state.set('review');
        },
        'image/jpeg',
        0.9,
      );
    } catch {
      this.previewFailed();
    }
  }

  protected retake(): void {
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
    if (this.state() !== 'review' || !this.image) return;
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
    this.previewUrl.set('');
    this.image = null;
  }
}
