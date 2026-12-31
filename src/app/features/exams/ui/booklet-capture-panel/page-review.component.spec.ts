import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ImagePreprocessingService } from '../../data-access/image-preprocessing.service';
import { PageReviewComponent } from './page-review.component';

describe('Revisión privada de la hoja', () => {
  const owner = { id: 'a', nombre: 'Prueba Local' };
  const source = new File([], 'entrada');
  const photo = { blob: new Blob(), width: 960, height: 1280 };
  const process = vi.fn();
  const locate = vi.fn();
  const protect = vi.fn();

  function mount() {
    process.mockReset();
    locate.mockReset();
    protect.mockReset();
    TestBed.configureTestingModule({
      imports: [PageReviewComponent],
      providers: [{ provide: ImagePreprocessingService, useValue: { process, locate, protect } }],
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
    expect(locate).not.toHaveBeenCalled();
  });

  it('expone únicamente Ampliar, Recortar y Girar 90° sin controles eliminados', async () => {
    const { root, fixture, action, review, cancel } = mount();
    process.mockResolvedValue(photo);
    const result = review();
    await fixture.whenStable();
    fixture.detectChanges();
    const toolLabels = Array.from(root.querySelectorAll('.tools button')).map((b) =>
      b.textContent?.trim(),
    );
    expect(toolLabels).toEqual(['Ampliar', 'Recortar', 'Girar 90°']);
    expect(action().textContent).toContain('Ver copia protegida');
    expect(root.querySelector('dialog input')).toBeNull();
    expect(locate).not.toHaveBeenCalled();
    expect(action().disabled).toBe(false);
    cancel();
    await expect(result).resolves.toBeNull();
  });

  it('oculta una sugerencia con un toque, permite deshacer y guarda solo la zona elegida', async () => {
    const { root, fixture, action } = mount();
    const zone = { left: 0.09, top: 0.01, right: 0.51, bottom: 0.06 };
    const settings = {
      file: source,
      identity: { kind: 'unread' as const },
      masks: [],
      suggestions: [zone],
      geometry: { turn: 0, corners: null, contrast: true },
    };
    process.mockResolvedValue(photo);
    protect.mockResolvedValue({ ...settings, masks: [zone] });
    const result = fixture.componentInstance.review(source, [owner], 3, settings);
    await fixture.whenStable();
    fixture.detectChanges();
    const tool = (text: string) => {
      [...root.querySelectorAll<HTMLButtonElement>('.tools button')]
        .find((b) => b.textContent?.trim() === text)!
        .click();
      fixture.detectChanges();
    };
    const suggestion = () => root.querySelector<HTMLButtonElement>('button.suggestion');
    tool('Ampliar');
    suggestion()!.click();
    fixture.detectChanges();
    expect(suggestion()).toBeNull();
    expect(root.querySelectorAll('.mask')).toHaveLength(1);
    expect(root.querySelector('.point')).toBeNull();
    expect(action().disabled).toBe(false);
    tool('Deshacer');
    expect(suggestion()).not.toBeNull();
    expect(root.querySelector('.mask')).toBeNull();
    tool('Ocultar recuadro');
    action().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(protect.mock.calls[0][1].masks).toEqual([zone]);
    action().click();
    await expect(result).resolves.toMatchObject({ masks: [zone] });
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

  it('permite recortar la imagen por lados, reubicar máscaras y guardar la copia protegida', async () => {
    const { root, fixture, action, review } = mount();
    process.mockResolvedValue(photo);
    const masks = [{ left: 0.03, top: 0.04, right: 0.97, bottom: 0.11 }];
    locate.mockResolvedValue({
      geometry: { turn: 0, corners: null, contrast: true },
      identity: { kind: 'unique', id: 'a' },
      masks,
    });
    const result = review();
    await fixture.whenStable();
    fixture.detectChanges();

    const click = (text: string) => {
      Array.from(root.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === text)!
        .click();
      fixture.detectChanges();
    };

    click('Recortar');
    await fixture.whenStable();
    fixture.detectChanges();

    const topEdge = root.querySelector<HTMLButtonElement>('button[data-side="top"]')!;
    expect(topEdge).not.toBeNull();
    topEdge.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    topEdge.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();

    const cropFrame = root.querySelector<HTMLElement>('[data-testid="crop-frame"]')!;
    expect(parseFloat(cropFrame.style.top)).toBeCloseTo(8);
    expect(parseFloat(cropFrame.style.height)).toBeCloseTo(92);

    click('Aplicar recorte');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(locate).toHaveBeenCalledOnce();
    expect(root.querySelectorAll('.mask')).toHaveLength(1);

    const copy = {
      file: new File([], 'salida'),
      masks,
      identity: { kind: 'unique' as const, id: 'a' },
      geometry: { turn: 0, corners: null, contrast: true },
    };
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
