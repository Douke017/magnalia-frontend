import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { fullPage, outputSize, validCorners } from './image-preprocessing.cpu';
import { bookletIdentity, checkIdentity } from './photo-identity';
import { expandHeaderLineMasks, ImagePreprocessingService } from './image-preprocessing.service';

describe('Preparación local de hojas', () => {
  const roster = [
    { id: 'a', nombre: 'Díaz Sol' },
    { id: 'b', nombre: 'Otra Persona' },
  ];
  const region = { left: 0.2, top: 0.02, right: 0.6, bottom: 0.1 };
  const line = { text: 'Nombre: Sol Diaz', confidence: 90, region };
  it('coteja nombres completos sin depender de tildes ni orden', () => {
    expect(checkIdentity([line], roster)).toEqual({
      identity: { kind: 'unique', id: 'a' },
      masks: [region],
    });
    expect(checkIdentity([line], [...roster, { id: 'c', nombre: 'Sol Diaz' }]).identity.kind).toBe(
      'ambiguous',
    );
  });
  it('evita identificar por fragmentos, correo o lecturas de baja confianza', () => {
    for (const reading of [
      { ...line, text: 'Dia zzz aaa' },
      { ...line, text: 'Sol' },
      { ...line, confidence: 40 },
      { ...line, confidence: NaN },
    ]) {
      expect(checkIdentity([reading], roster)).toEqual({
        identity: { kind: 'unread' },
        masks: [region],
      });
    }
    const second = { ...region, top: 0.8, bottom: 0.9 };
    expect(
      checkIdentity([line, { ...line, text: 'local@example.invalid', region: second }], roster),
    ).toEqual({ identity: { kind: 'unread' }, masks: [region, second] });
  });
  it('aprovecha una segunda lectura del encabezado sin ocultar el cálculo ni forzar una inscripción', () => {
    const formula = { ...line, text: '−x + 1 = 0', region: { ...region, top: 0.11, bottom: 0.15 } };
    const hint = { ...line, text: 'Nombrf: A. B.' };
    const nested = { ...line, region: { ...region, left: 0.25, right: 0.5 } };
    expect(checkIdentity([formula, line], roster)).toEqual({
      identity: { kind: 'unique', id: 'a' },
      masks: [region],
    });
    expect(checkIdentity([hint, formula, nested], roster)).toEqual({
      identity: { kind: 'unread' },
      masks: [region],
    });
  });

  it('reconoce Nombre + Apellido inequívoco con tolerancia manuscrita y oculta nombres fuera de nómina en el margen superior', () => {
    const extendedRoster = [
      { id: 'est-1', nombre: 'Mateo Solís Prado' },
      { id: 'est-2', nombre: 'Lucía Vega Paredes' },
    ];
    const partialFirstPass = {
      text: 'Solis',
      confidence: 51,
      region: { left: 0.12, top: 0.02, right: 0.3, bottom: 0.07 },
    };
    const headerSecondPass = {
      text: 'Matco Solis FECHA Dia Mes Ano',
      confidence: 64,
      region: { left: 0.1, top: 0.015, right: 0.65, bottom: 0.08 },
    };
    expect(checkIdentity([partialFirstPass, headerSecondPass], extendedRoster)).toEqual({
      identity: { kind: 'unique', id: 'est-1' },
      masks: [partialFirstPass.region, headerSecondPass.region],
    });

    const homonymRoster = [...extendedRoster, { id: 'est-3', nombre: 'Mateo Solís Rojas' }];
    expect(checkIdentity([headerSecondPass], homonymRoster).identity).toEqual({
      kind: 'ambiguous',
    });

    const unlistedTopName = {
      text: 'Bruno Salazar',
      confidence: 62,
      region: { left: 0.08, top: 0.02, right: 0.45, bottom: 0.07 },
    };
    expect(checkIdentity([unlistedTopName], extendedRoster)).toEqual({
      identity: { kind: 'unread' },
      masks: [unlistedTopName.region],
    });
  });

  it('reconoce nombres con segundo nombre adicional o cajas divididas en encabezado, expande la máscara horizontal y nunca borra prosa matemática intermedia', () => {
    const parallelRoster = [
      { id: 'est-a', nombre: 'Mateo Solís Prado' },
      { id: 'est-b', nombre: 'Camila Arce Paredes' },
      { id: 'est-c', nombre: 'Sara Lara Vega' },
    ];

    const middleNameAndSplitHeader = [
      {
        text: 'Mateo Cri',
        confidence: 52,
        region: { left: 0.14, top: 0.085, right: 0.28, bottom: 0.132 },
      },
      {
        text: 'stian Solis Prado',
        confidence: 65,
        region: { left: 0.285, top: 0.082, right: 0.48, bottom: 0.135 },
      },
      {
        text: 'El limite esta definido como una aproximacion a una parte del plano para este caso',
        confidence: 74,
        region: { left: 0.12, top: 0.56, right: 0.94, bottom: 0.61 },
      },
    ];

    const checked = checkIdentity(middleNameAndSplitHeader, parallelRoster);
    expect(checked.identity).toEqual({ kind: 'unique', id: 'est-a' });
    expect(checked.masks).toHaveLength(3);
    expect(checked.masks.every((m) => m.bottom < 0.2)).toBe(true);

    const expanded = expandHeaderLineMasks(checked.masks);
    expect(expanded.every((m) => m.left === 0.03 && m.right === 0.97)).toBe(true);
  });

  it('propone solo una inscripción para todo el cuadernillo y omite las hojas sin nombre', () => {
    const a = checkIdentity([line], roster).identity;
    const b = checkIdentity([{ ...line, text: 'Otra Persona' }], roster).identity;
    const empty = checkIdentity([], roster).identity;
    expect(bookletIdentity([empty, a, empty, a])).toEqual({ kind: 'unique', id: 'a' });
    expect(bookletIdentity([empty, empty])).toEqual({ kind: 'unread' });
    expect(bookletIdentity([a, empty, b])).toEqual({ kind: 'ambiguous' });
    expect(bookletIdentity([a, { kind: 'ambiguous' }])).toEqual({ kind: 'ambiguous' });
  });
  it('conserva los extremos y respeta el giro sin aceptar esquinas cruzadas', () => {
    expect(outputSize(960, 1280, fullPage)).toEqual([960, 1280]);
    expect(outputSize(960, 1280, [fullPage[3], ...fullPage.slice(0, 3)])).toEqual([1280, 960]);
    expect(validCorners([fullPage[1], fullPage[0], fullPage[2], fullPage[3]])).toBe(false);
    expect(() => outputSize(960, 1280, [])).toThrow();
  });
  it.each([true, false])(
    'conserva las zonas y la opción de contraste (%s) al preparar la copia final',
    async (contrast) => {
      const service = TestBed.inject(ImagePreprocessingService);
      const signal = new AbortController().signal;
      const image = { blob: new Blob(), width: 960, height: 1280 };
      // Stop at the worker boundary. A failed correction must never return the input.
      const process = vi.spyOn(service, 'process').mockRejectedValue(new Error('Worker'));
      try {
        await expect(
          service.protect(
            image,
            {
              geometry: { corners: null, turn: 0, contrast },
              identity: { kind: 'unread' },
              masks: [region],
            },
            1,
            signal,
          ),
        ).rejects.toThrow('Worker');
        expect(process).toHaveBeenCalledExactlyOnceWith(
          { kind: 'protect', blob: image.blob, masks: [region], contrast },
          signal,
        );
      } finally {
        process.mockRestore();
      }
    },
  );
  it('descarta un resultado tardío y termina el worker al cancelar', async () => {
    const terminate = vi.fn();
    class TestWorker {
      terminate = terminate;
      postMessage = vi.fn();
    }
    vi.stubGlobal('Worker', TestWorker);
    try {
      const controller = new AbortController();
      const pending = TestBed.inject(ImagePreprocessingService).process(
        { kind: 'protect', blob: new Blob(), masks: [], contrast: true },
        controller.signal,
      );
      controller.abort();
      await expect(pending).rejects.toThrow();
      expect(terminate).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
