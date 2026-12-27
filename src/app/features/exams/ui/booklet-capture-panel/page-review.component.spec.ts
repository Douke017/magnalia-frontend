import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ImagePreprocessingService } from '../../data-access/image-preprocessing.service';
import { PageReviewComponent } from './page-review.component';

describe('Revisión privada de la hoja', () => {
  const owner = { id: 'a', nombre: 'Prueba Local' };
  // Opaque handles only. Pixel processing is checked separately on device.
  const source = new File([], 'entrada');
  const photo = { blob: new Blob(), width: 960, height: 1280 };
  const process = vi.fn();
  const read = vi.fn();

  function mount() {
    process.mockReset();
    read.mockReset();
    TestBed.configureTestingModule({
      imports: [PageReviewComponent],
      providers: [{ provide: ImagePreprocessingService, useValue: { process, read } }],
    });
    const fixture = TestBed.createComponent(PageReviewComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const dialog = root.querySelector('dialog')!;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    const action = () => root.querySelector<HTMLButtonElement>('button.action')!;
    const cancel = () => root.querySelector<HTMLButtonElement>('footer button')!.click();
    const review = () =>
      fixture.componentInstance.review(source, [owner], 1, {
        file: source,
        identity: { kind: 'unread' },
        masks: [],
        geometry: { turn: 0, corners: null, contrast: true },
      });
    return { root, fixture, action, review, cancel };
  }

  it('conserva la hoja al fallar, ofrece reintentar y descarta sin devolver el original', async () => {
    const { fixture, action, review, cancel } = mount();
    process.mockRejectedValue(new Error());
    const result = review();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(action().textContent).toContain('Reintentar');
    action().click();
    expect(process).toHaveBeenCalledTimes(2);
    cancel();
    await expect(result).resolves.toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it('revisa la privacidad sin exigir un nombre en hojas de continuación', async () => {
    const { root, fixture, action, review, cancel } = mount();
    process.mockResolvedValue(photo);
    read.mockResolvedValue([]);
    const result = review();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(action().textContent).toContain('Ver copia protegida');
    expect(root.querySelector('dialog input')).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(action().disabled).toBe(false);
    expect(process).toHaveBeenCalledTimes(1);
    cancel();
    await expect(result).resolves.toBeNull();
  });
});
