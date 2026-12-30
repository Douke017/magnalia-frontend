import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { BookletCameraComponent } from './booklet-camera.component';

function mediaDevices(getUserMedia: () => Promise<MediaStream>): void {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
}

describe('BookletCameraComponent', () => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

  afterEach(() => {
    if (descriptor) Object.defineProperty(navigator, 'mediaDevices', descriptor);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
    vi.restoreAllMocks();
  });

  it('keeps every visible edge when retaking a photo and releases the stream on close', async () => {
    const stop = vi.fn();
    const track = Object.assign(new EventTarget(), { stop });
    const stream = {
      getTracks: () => [track],
      getVideoTracks: () => [track],
    } as unknown as MediaStream;
    const request = vi.fn().mockResolvedValue(stream);
    mediaDevices(request);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as never);
    const captured = [
      new Blob(['first'], { type: 'image/jpeg' }),
      new Blob(['replacement'], { type: 'image/jpeg' }),
    ];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) =>
      callback(captured.shift()!),
    );
    const fixture = TestBed.createComponent(BookletCameraComponent);
    const received = vi.fn();
    fixture.componentInstance.photo.subscribe(received);
    fixture.detectChanges();
    await fixture.whenStable();
    const element: HTMLElement = fixture.nativeElement;
    const video = element.querySelector('video')!;
    Object.defineProperties(video, { videoWidth: { value: 640 }, videoHeight: { value: 480 } });
    video.dispatchEvent(new Event('playing'));
    fixture.detectChanges();
    const click = (label: string) => {
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click();
      fixture.detectChanges();
    };
    click('Tomar');
    expect(element.querySelector('img')).not.toBeNull();
    click('Repetir');
    click('Tomar');
    click('Usar foto');
    expect(await received.mock.calls[0][0].text()).toBe('replacement');
    expect(drawImage).toHaveBeenNthCalledWith(1, video, 0, 0, 640, 480);
    expect(drawImage).toHaveBeenLastCalledWith(video, 0, 0, 640, 480);
    expect(request).toHaveBeenCalledWith({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 2560 },
        height: { ideal: 1920 },
      },
    });
    fixture.destroy();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('enables continuous autofocus when supported and falls back on OverconstrainedError', async () => {
    const stop = vi.fn();
    const applyConstraints = vi.fn().mockResolvedValue(undefined);
    const track = Object.assign(new EventTarget(), {
      stop,
      getCapabilities: () => ({ focusMode: ['manual', 'continuous'] }),
      applyConstraints,
    });
    const stream = {
      getTracks: () => [track],
      getVideoTracks: () => [track],
    } as unknown as MediaStream;
    const request = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('', 'OverconstrainedError'))
      .mockResolvedValueOnce(stream);
    mediaDevices(request);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    const fixture = TestBed.createComponent(BookletCameraComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(applyConstraints).toHaveBeenCalled());

    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith({
      audio: false,
      video: { facingMode: { ideal: 'environment' } },
    });
    expect(applyConstraints).toHaveBeenCalledWith({
      advanced: [{ focusMode: 'continuous' }],
    });
    fixture.destroy();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('stops a stream that resolves after the camera was cancelled', async () => {
    const stop = vi.fn();
    let resolve!: (stream: MediaStream) => void;
    mediaDevices(
      () =>
        new Promise((result) => {
          resolve = result;
        }),
    );
    const fixture = TestBed.createComponent(BookletCameraComponent);
    fixture.detectChanges();
    fixture.destroy();
    resolve({ getTracks: () => [{ stop }] } as unknown as MediaStream);
    await Promise.resolve();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('offers attachment when permission is denied', async () => {
    mediaDevices(() => Promise.reject(new DOMException('', 'NotAllowedError')));
    const fixture = TestBed.createComponent(BookletCameraComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'permiso de cámara fue denegado',
    );
    expect(element.textContent).toContain('Adjuntar fotos');
  });

  it('keeps the captured photo and Usar foto available when the video track ends during review', async () => {
    const stop = vi.fn();
    const track = Object.assign(new EventTarget(), { stop, readyState: 'live' });
    const stream = {
      getTracks: () => [track],
      getVideoTracks: () => [track],
    } as unknown as MediaStream;
    const request = vi.fn().mockResolvedValue(stream);
    mediaDevices(request);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) =>
      callback(new Blob(['captured-photo'], { type: 'image/jpeg' })),
    );

    const fixture = TestBed.createComponent(BookletCameraComponent);
    const received = vi.fn();
    fixture.componentInstance.photo.subscribe(received);
    fixture.detectChanges();
    await fixture.whenStable();

    const element: HTMLElement = fixture.nativeElement;
    const video = element.querySelector('video')!;
    Object.defineProperties(video, { videoWidth: { value: 640 }, videoHeight: { value: 480 } });
    video.dispatchEvent(new Event('playing'));
    fixture.detectChanges();

    const findButton = (label: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

    findButton('Tomar')!.click();
    fixture.detectChanges();
    expect(findButton('Usar foto')).toBeDefined();

    track.readyState = 'ended';
    track.dispatchEvent(new Event('ended'));
    fixture.detectChanges();

    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(element.querySelector('img')).not.toBeNull();
    const useButton = findButton('Usar foto');
    expect(useButton).toBeDefined();

    useButton!.click();
    expect(received).toHaveBeenCalledTimes(1);
    expect(await received.mock.calls[0][0].text()).toBe('captured-photo');

    findButton('Repetir')!.click();
    await fixture.whenStable();
    expect(request).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });
});
