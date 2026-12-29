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
  const protect = vi.fn();

  function mount() {
    process.mockReset();
    read.mockReset();
    protect.mockReset();
    TestBed.configureTestingModule({
      imports: [PageReviewComponent],
      providers: [{ provide: ImagePreprocessingService, useValue: { process, read, protect } }],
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

  it.each([false, true])(
    'permite marcar el borde sin desplazar toques interiores (zoom %s)',
    async (zoom) => {
      const { root, fixture, action, review, cancel } = mount();
      process.mockResolvedValue(photo);
      const result = review();
      await fixture.whenStable();
      fixture.detectChanges();
      if (zoom) {
        root.querySelector<HTMLButtonElement>('.tools button')!.click();
        fixture.detectChanges();
      }
      const gutter = root.querySelector<HTMLElement>('.gutter')!;
      expect(gutter.classList.contains('zoom')).toBe(zoom);
      const sheet = root.querySelector<HTMLElement>('.sheet')!;
      const width = zoom ? 600 : 300;
      const bounds = new DOMRect(zoom ? -240 : 30, 100, width, 400);
      vi.spyOn(sheet, 'getBoundingClientRect').mockReturnValue(bounds);
      const tap = (clientX: number, clientY: number) => {
        gutter.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY }));
        fixture.detectChanges();
      };
      const edge = zoom ? bounds.right : bounds.left;
      tap(edge, bounds.top - 24);
      expect(root.querySelector('.point')).toBeNull();
      tap(edge + (zoom ? 10 : -10), bounds.top - 12);
      expect(action().disabled).toBe(true);
      tap(edge + (zoom ? -120 : 120), bounds.top + 12);
      const mask = sheet.querySelector<HTMLElement>('.mask')!;
      expect(mask.style.top).toBe('0%');
      expect(mask.style.height).toBe('3%');
      expect(parseFloat(mask.style.left)).toBeCloseTo(zoom ? 80 : 0);
      expect(parseFloat(mask.style.width)).toBeCloseTo(zoom ? 20 : 40);
      expect(action().disabled).toBe(false);
      cancel();
      await expect(result).resolves.toBeNull();
    },
  );

  it('puede deshacer la franja y solo acepta el límite que pasó por la vista previa', async () => {
    const { root, fixture, action, review } = mount();
    process.mockResolvedValue(photo);
    const result = review();
    await fixture.whenStable();
    fixture.detectChanges();
    const click = (text: string) => {
      Array.from(root.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === text)!
        .click();
      fixture.detectChanges();
    };
    click('Ocultar encabezado');
    expect(root.querySelectorAll('.mask')).toHaveLength(1);
    click('Deshacer');
    expect(root.querySelector('.mask')).toBeNull();
    click('Ocultar encabezado');
    const slider = root.querySelector<HTMLInputElement>('input[type="range"]')!;
    slider.value = '4.5';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    const masks = [{ top: 0, left: 0, right: 1, bottom: 0.045 }];
    const copy = { file: new File([], 'salida'), masks, identity: { kind: 'unread' } };
    protect.mockResolvedValue(copy);
    action().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(protect).toHaveBeenCalledWith(
      photo,
      expect.objectContaining({ masks }),
      1,
      expect.anything(),
    );
    expect(action().textContent).toContain('Guardar cambios');
    action().click();
    await expect(result).resolves.toBe(copy);
  });
});
