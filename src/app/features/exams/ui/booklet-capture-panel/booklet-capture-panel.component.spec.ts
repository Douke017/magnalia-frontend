import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { ImagePreprocessingService } from '../../data-access/image-preprocessing.service';
import type { PageIdentity } from '../../data-access/photo-identity';
import { PageReviewComponent } from './page-review.component';
import { BookletCapturePanelComponent } from './booklet-capture-panel.component';

const jpeg = () =>
  new File([new Uint8Array([255, 216, 255, 224])], 'test.jpg', { type: 'image/jpeg' });

function mount(identity: PageIdentity) {
  const preparePage = vi.fn(async () => ({
    file: jpeg(),
    identity,
    masks: [],
    geometry: { turn: 0, corners: null, contrast: true },
  }));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ImagePreprocessingService, useValue: { preparePage } },
    ],
  });
  const fixture = TestBed.createComponent(BookletCapturePanelComponent);
  fixture.componentRef.setInput('examId', 'exam');
  fixture.componentRef.setInput('sectionId', 'section');
  fixture.componentRef.setInput('submissionState', { type: 'idle' });
  fixture.componentRef.setInput('roster', {
    type: 'loaded',
    enrollments: [
      { id: 'a', nombre: 'Prueba Local', correo: 'a@example.test' },
      {
        id: 'b',
        nombre: identity.kind === 'ambiguous' ? 'Prueba Local' : 'Otra Persona',
        correo: 'b@example.test',
      },
    ],
  });
  const sent = vi.fn();
  fixture.componentInstance.submitBookletRequest.subscribe(sent);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const button = (label: string) => {
    const target = [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === label,
    );
    expect(target).toBeDefined();
    target!.click();
    fixture.detectChanges();
  };
  const footer = () => {
    const visible = root.querySelectorAll<HTMLButtonElement>(
      '.capture-panel__pie button:not([hidden])',
    );
    expect(visible).toHaveLength(1);
    return visible[0].textContent!.trim();
  };
  const gallery = root.querySelector<HTMLInputElement>('#input-gallery-pages')!;
  const attach = async (count: number) => {
    Object.defineProperty(gallery, 'files', { value: Array.from({ length: count }, jpeg) });
    gallery.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(preparePage).toHaveBeenCalledTimes(count));
    await fixture.whenStable();
    fixture.detectChanges();
    root
      .querySelectorAll('.privacy__header img')
      .forEach((img) => img.dispatchEvent(new Event('load')));
    fixture.detectChanges();
  };
  return { fixture, root, button, footer, attach, sent, preparePage };
}

describe('Captura con revisión local', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reutiliza solo la inscripción coincidente del lote y la descarta al mezclar hojas', async () => {
    const { attach, preparePage } = mount({ kind: 'unique', id: 'b' });
    preparePage.mockResolvedValueOnce({
      file: jpeg(),
      identity: { kind: 'unique', id: 'a' },
      masks: [],
      geometry: { turn: 0, corners: null, contrast: true },
    });
    await attach(3);
    expect(preparePage.mock.calls.map((args: unknown[]) => args[4])).toEqual([
      undefined,
      'a',
      undefined,
    ]);
  });

  it('shows one final check and blocks sending when a recognized name remains visible', async () => {
    const identity: PageIdentity = { kind: 'unique', id: 'a' };
    const { root, attach, preparePage, sent } = mount(identity);
    const page = {
      file: jpeg(),
      identity,
      masks: [],
      geometry: { turn: 0, corners: null, contrast: true },
      exposedName: true,
    };
    preparePage.mockResolvedValueOnce(page);
    await attach(1);
    const preview = root.querySelector('app-booklet-privacy')!;
    expect(preview.textContent).toContain('Antes de enviar');
    expect(preview.textContent).not.toContain('Editar');
    expect(preview.textContent).toContain('Sustituye esta hoja');
    const check = preview.querySelector<HTMLInputElement>('[data-testid=privacy-review]')!;
    expect(check.disabled).toBe(true);
    const submit = root.querySelector<HTMLButtonElement>('[data-testid=btn-submit-booklet]')!;
    expect(submit.disabled).toBe(true);
    submit.click();
    expect(sent).not.toHaveBeenCalled();
  });

  it('keeps unlisted headers pending after choosing a student and resets review on a new copy', async () => {
    const { fixture, root, preparePage, attach, sent } = mount({ kind: 'unique', id: 'a' });
    const page = {
      file: jpeg(),
      identity: { kind: 'unread' as const },
      masks: [],
      geometry: { turn: 0, corners: null, contrast: true },
      pendingNameReview: true,
    };
    preparePage.mockResolvedValueOnce(page);
    await attach(2);
    const final = root.querySelector<HTMLInputElement>('[data-testid=privacy-review]')!;
    expect(root.querySelector<HTMLInputElement>('#capture-student')!.value).toBe('Prueba Local');
    expect(final.disabled).toBe(true);
    expect(
      root.querySelector('app-booklet-privacy .privacy__page [role="status"]')?.textContent,
    ).toContain('Posible nombre');
    const confirm = () => root.querySelector<HTMLInputElement>('.privacy__header-check input')!;
    confirm().click();
    fixture.detectChanges();
    expect(final.disabled).toBe(false);
    final.click();
    fixture.detectChanges();
    expect(final.checked).toBe(true);
    vi.spyOn(PageReviewComponent.prototype, 'review').mockResolvedValue({ ...page, file: jpeg() });
    root.querySelector<HTMLButtonElement>('[aria-label="Ocultar dato en hoja 1"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    root.querySelector<HTMLImageElement>('.privacy__header img')!.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(confirm().checked).toBe(false);
    expect(final.checked).toBe(false);
    expect(final.disabled).toBe(true);
    expect(sent).not.toHaveBeenCalled();
  });
  it('permite ocultar un dato desde la revisión y exige confirmar de nuevo incluso al cancelar', async () => {
    const { root, fixture, attach, footer } = mount({ kind: 'unique', id: 'a' });
    const review = vi.spyOn(PageReviewComponent.prototype, 'review').mockResolvedValue(null);
    await attach(2);
    const check = root.querySelector<HTMLInputElement>('[data-testid=privacy-review]')!;
    check.click();
    fixture.detectChanges();
    expect(footer()).toBe('Confirmar y enviar');
    root
      .querySelector<HTMLButtonElement>(
        'app-booklet-privacy [aria-label="Ocultar dato en hoja 2"]',
      )!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(review).toHaveBeenCalledOnce();
    expect(review.mock.calls[0][2]).toBe(2);
    expect(check.checked).toBe(false);
    expect(footer()).toBe('Revisar privacidad');
  });

  it('exige revisar la mezcla de estudiantes antes de confirmar la privacidad', async () => {
    const { fixture, root, preparePage, attach, button, footer } = mount({
      kind: 'unique',
      id: 'a',
    });
    preparePage.mockResolvedValueOnce({
      file: jpeg(),
      identity: { kind: 'unique', id: 'b' },
      masks: [],
      geometry: { turn: 0, corners: null, contrast: true },
    });
    await attach(2);
    button('Elegir estudiante');
    root.querySelector<HTMLButtonElement>('[role=option]')!.click();
    fixture.detectChanges();
    const conflict = root.querySelector<HTMLInputElement>('.capture-panel__conflict input')!;
    const review = root.querySelector<HTMLInputElement>('[data-testid=privacy-review]')!;
    expect(review.disabled).toBe(true);
    button('Comprobar hojas');
    expect(document.activeElement).toBe(conflict);
    conflict.click();
    fixture.detectChanges();
    expect(review.disabled).toBe(false);
    review.click();
    fixture.detectChanges();
    expect(footer()).toBe('Confirmar y enviar');
    conflict.click();
    fixture.detectChanges();
    expect(review.checked).toBe(false);
    expect(review.disabled).toBe(true);
  });

  it('enfoca el buscador con seis hojas, exige distinguir homónimos y renueva la revisión al cambiar', async () => {
    const { root, button, footer, attach, sent, fixture } = mount({ kind: 'ambiguous' });
    await attach(6);
    const field = root.querySelector<HTMLInputElement>('#capture-student')!;
    expect(field.value).toBe('');
    expect(footer()).toBe('Elegir estudiante');
    button('Elegir estudiante');
    expect(document.activeElement).toBe(field);
    const options = root.querySelectorAll<HTMLButtonElement>('[role=option]');
    expect(options).toHaveLength(2);
    options[0].click();
    fixture.detectChanges();
    expect(footer()).toBe('Revisar privacidad');
    button('Revisar privacidad');
    expect(document.activeElement?.id).toBe('privacy-title');
    const check = root.querySelector<HTMLInputElement>('[data-testid=privacy-review]')!;
    check.click();
    fixture.detectChanges();
    expect(footer()).toBe('Confirmar y enviar');
    field.value = 'b@example.test';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[role=option]')!.click();
    fixture.detectChanges();
    expect(check.checked).toBe(false);
    expect(footer()).toBe('Revisar privacidad');
    expect(root.querySelectorAll('.capture-panel__thumbnail')).toHaveLength(6);
    expect(sent).not.toHaveBeenCalled();
  });

  it('propone una inscripción inequívoca y todavía exige la revisión', async () => {
    const { root, footer, attach, sent } = mount({ kind: 'unique', id: 'a' });
    await attach(1);
    expect(root.querySelector<HTMLInputElement>('#capture-student')!.value).toBe('Prueba Local');
    expect(footer()).toBe('Revisar privacidad');
    expect(sent).not.toHaveBeenCalled();
  });

  it('mantiene la cámara entre tomas, conserva solo la aceptada y libera el vídeo al terminar', async () => {
    const stop = vi.fn();
    const track = Object.assign(new EventTarget(), { stop, readyState: 'live' });
    const devices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    const getUserMedia = vi.fn(async () => ({
      getTracks: () => [track],
      getVideoTracks: () => [track],
    }));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    try {
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        drawImage: vi.fn(),
      } as never);
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) =>
        callback(jpeg()),
      );
      const { root, fixture, button, sent, preparePage } = mount({ kind: 'unread' });
      button('Tomar foto');
      await fixture.whenStable();
      const video = root.querySelector('video')!;
      Object.defineProperties(video, { videoWidth: { value: 640 }, videoHeight: { value: 480 } });
      video.dispatchEvent(new Event('playing'));
      fixture.detectChanges();
      button('Tomar');
      button('Repetir');
      button('Tomar');
      button('Usar foto');
      await vi.waitFor(() => expect(preparePage).toHaveBeenCalledOnce());
      await fixture.whenStable();
      fixture.detectChanges();
      expect(root.querySelector('dialog.camera')?.textContent).toContain('1 hoja aceptada');
      button('Tomar');
      button('Terminar');
      expect(root.querySelector('dialog.camera')).toBeNull();
      expect(root.querySelectorAll('.capture-panel__thumbnail')).toHaveLength(1);
      expect(getUserMedia).toHaveBeenCalledOnce();
      expect(stop).toHaveBeenCalledOnce();
      expect(preparePage).toHaveBeenCalledOnce();
      expect(sent).not.toHaveBeenCalled();
    } finally {
      if (devices) Object.defineProperty(navigator, 'mediaDevices', devices);
      else Reflect.deleteProperty(navigator, 'mediaDevices');
    }
  });
});

describe('Booklet roster suggestions', () => {
  const pageWithHints = (studentHints: string[]) => ({
    file: jpeg(),
    identity: { kind: 'unread' as const },
    masks: [],
    studentHints,
    geometry: { turn: 0, corners: null, contrast: true },
  });
  it('requires a deliberate choice and supports hints beyond the first twelve entries', async () => {
    const { root, fixture, attach, preparePage, sent } = mount({ kind: 'unread' });
    fixture.componentRef.setInput('roster', {
      type: 'loaded',
      enrollments: Array.from({ length: 15 }, (_, i) => ({
        id: String(i),
        nombre: 'Estudiante ' + i,
        correo: 'student' + i + '@example.test',
      })),
    });
    preparePage.mockResolvedValueOnce(pageWithHints(['14']));
    await attach(1);
    const input = root.querySelector<HTMLInputElement>('#capture-student')!;
    expect(input.value).toBe('');
    const suggestion = root.querySelector<HTMLButtonElement>('[data-testid=student-hint]')!;
    expect(suggestion.textContent).toContain('Estudiante 14');
    suggestion.click();
    fixture.detectChanges();
    expect(input.value).toBe('Estudiante 14');
    expect(root.querySelector('app-booklet-privacy')?.textContent).toContain(
      'posible nombre sin ocultar',
    );
    expect(root.querySelector('[data-testid=student-hint]')).toBeNull();
    expect(sent).not.toHaveBeenCalled();
  });
  it('conserva una sola sugerencia común sin elegir al alumno', async () => {
    const { root, attach, preparePage } = mount({ kind: 'unread' });
    preparePage
      .mockResolvedValueOnce(pageWithHints(['a', 'b']))
      .mockResolvedValueOnce(pageWithHints(['b']));
    await attach(2);
    expect(root.querySelector('[data-testid=student-hint]')?.textContent).toContain('Otra Persona');
    expect(root.textContent).toContain('2 hojas coinciden');
    expect(root.querySelector<HTMLInputElement>('#capture-student')!.value).toBe('');
  });
  it('descarta la precarga si una hoja nueva apunta a otra inscripción', async () => {
    const { root, attach, preparePage } = mount({ kind: 'unread' });
    preparePage
      .mockResolvedValueOnce({ ...pageWithHints([]), identity: { kind: 'unique', id: 'a' } })
      .mockResolvedValueOnce(pageWithHints(['b']));
    await attach(2);
    expect(root.querySelector<HTMLInputElement>('#capture-student')!.value).toBe('');
    expect(root.querySelector('[data-testid=student-hint]')).toBeNull();
    expect(root.textContent).toContain('Posible mezcla');
  });
  it('una lectura débil solo corrobora otra hoja y pierde el apoyo al quitarla', async () => {
    const { root, fixture, attach, preparePage } = mount({ kind: 'unread' });
    const weak = { ...pageWithHints([]), corroboratingHint: 'a' };
    preparePage.mockResolvedValueOnce(weak).mockResolvedValueOnce(pageWithHints(['a']));
    await attach(2);
    expect(root.textContent).toContain('2 hojas coinciden');
    root.querySelector<HTMLButtonElement>('[data-testid=btn-remove-page-2]')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[data-testid=student-hint]')).toBeNull();
    expect(root.querySelector<HTMLInputElement>('#capture-student')!.value).toBe('');
  });

  it('suppresses competing suggestions across pages', async () => {
    const { root, attach, preparePage } = mount({ kind: 'unread' });
    preparePage
      .mockResolvedValueOnce(pageWithHints(['a']))
      .mockResolvedValueOnce(pageWithHints(['b']));
    await attach(2);
    expect(root.querySelector('[data-testid=student-hint]')).toBeNull();
    expect(root.querySelector<HTMLInputElement>('#capture-student')!.value).toBe('');
  });
});

describe('Mixed handwriting and math', () => {
  it('points to the affected page without assigning a student or confirming privacy', async () => {
    const { root, attach, preparePage, sent } = mount({ kind: 'unread' });
    const mixed = {
      file: jpeg(),
      identity: { kind: 'unread' as const },
      masks: [],
      uncertainHeader: true,
      geometry: { turn: 0, corners: null, contrast: true },
    };
    preparePage.mockResolvedValueOnce(mixed);
    await attach(2);
    const pages = root.querySelectorAll('.privacy__page');
    expect(pages[0].textContent).toContain('Revisa el encabezado');
    expect(pages[1].textContent).not.toContain('Revisa el encabezado');
    expect(root.querySelector<HTMLInputElement>('#capture-student')!.value).toBe('');
    expect(root.querySelector<HTMLInputElement>('[data-testid=privacy-review]')!.checked).toBe(
      false,
    );
    expect(sent).not.toHaveBeenCalled();
  });
});
