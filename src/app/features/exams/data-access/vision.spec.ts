import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { LocalVisionService } from './local-vision.service';
import { ImagePreprocessingService } from './image-preprocessing.service';
import { decidePage, decideVision, hasExposedName, repeatedNameBand } from './vision-policy';
import { paintRegions, rotateMask } from './image-preprocessing.cpu';
import { decodeLine, retryNameBand } from './vision-reader';
import {
  assessQuality,
  detectorBand,
  detectedRegions,
  lineRegions,
  prioritize,
  isolatedInkBand,
  rowMask,
} from './vision-regions';

const region = { left: 0.08, top: 0.03, right: 0.52, bottom: 0.06 };
const line = { region, text: 'Nombre: Sol Díaz', confidence: 95 };
const roster = [{ id: 'a', nombre: 'Díaz Sol' }];

describe('Decisiones de lectura local', () => {
  it('separa dos renglones con una franja blanca y conserva los extremos de la tinta', () => {
    const gray = new Uint8Array(10000).fill(255);
    for (const y of [0, 1, 2, 3, 8, 9, 10, 11]) gray.fill(0, 100 * y + 4, 100 * y + 57);
    expect(lineRegions(gray, 100, 100)).toEqual([
      { left: 0.04, top: 0, right: 0.57, bottom: 0.04 },
      { left: 0.04, top: 0.08, right: 0.57, bottom: 0.12 },
    ]);
  });
  it('acota las propuestas del detector a la foto y descarta señales débiles', () => {
    const map = new Float32Array(10000);
    for (let y = 0; y < 5; y++) map.fill(0.9, y * 100, y * 100 + 10);
    const [crop] = detectedRegions(map, 100, 100);
    expect(crop).toMatchObject({ top: 0, left: 0 });
    expect(detectedRegions(map.fill(0.1), 100, 100)).toEqual([]);
    expect(() => detectedRegions(map, 99, 100)).toThrow();
  });
  it('avisa sobre fondos vacíos y oscuros', () => {
    const gray = new Uint8Array(10000);
    expect(assessQuality(gray, 100, 100)).toBe('dark');
    expect(assessQuality(gray.fill(255), 100, 100)).toBe('blank');
  });
  it('reintenta solo texto de baja confianza sin eliminar signos de un cálculo', () => {
    expect(retryNameBand({ ...line, confidence: 79 })).toBe(true);
    expect(retryNameBand({ ...line, confidence: 80 })).toBe(false);
    for (const text of ['x = 2', 'Sol Díaz + x', 'Sol Díaz 2', 'Sol Díaz²', 'Sol']) {
      expect(retryNameBand({ ...line, text, confidence: 75 })).toBe(false);
    }
  });
  it('CTC colapsa repeticiones salvo cuando media un blanco y rechaza valores no finitos', () => {
    const alphabet = ['', 'ñ'];
    const reading = decodeLine(
      Float32Array.of(0.1, 0.9, 0.2, 0.8, 1, 0, 0.1, 0.9),
      alphabet,
      region,
    );
    expect(reading.text).toBe('ññ');
    expect(reading.confidence).toBeCloseTo(90);
    expect(() => decodeLine(Float32Array.of(0, NaN), alphabet, region)).toThrow();
  });
  it('acota la máscara al renglón, conserva la tilde y no decide entre homónimos', () => {
    expect(decideVision([line], [], roster)).toMatchObject({
      identity: { kind: 'unique', id: 'a' },
      masks: [region],
      suggestions: [],
      review: false,
    });
    expect(decideVision([{ ...line, text: 'Sol Diaz' }], [], roster).identity.kind).toBe('unread');
    expect(
      decideVision([line], [], [...roster, { id: 'b', nombre: 'Sol Díaz' }]).identity.kind,
    ).toBe('ambiguous');
  });
  it('la detección adicional puede sugerir una identidad sin ocultar el rectángulo', () => {
    expect(decideVision([], [line], roster)).toMatchObject({
      identity: { kind: 'unique', id: 'a' },
      masks: [],
      suggestions: [region],
      review: true,
    });
  });
  it('reserva para el docente las cajas mixtas, extensas o de bajo puntaje', () => {
    for (const item of [
      { ...line, text: 'Nombre: Sol Díaz x + 2' },
      { ...line, text: 'Nombre: Sol Díaz x-2' },
      { ...line, text: 'Nombre: Sol Díaz x²' },
      { ...line, confidence: 73 },
      { ...line, region: { ...region, left: 0, right: 1 } },
    ]) {
      expect(decideVision([item], [], roster)).toMatchObject({
        masks: [],
        suggestions: [item.region],
        review: true,
      });
    }
  });
});

describe('Disponibilidad del lector del dispositivo', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it('al cancelar durante la precarga termina el worker y descarta respuestas pendientes', async () => {
    const stop = vi.fn();
    vi.stubGlobal(
      'Worker',
      class {
        terminate = stop;
        postMessage = vi.fn();
      },
    );
    const service = TestBed.inject(LocalVisionService);
    vi.spyOn(service, 'supported', 'get').mockReturnValue(true);
    service.warmUp();
    const controller = new AbortController();
    const result = service.read(new Blob(), 'lines', controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(stop).toHaveBeenCalledOnce();
    expect(service.state()).toBe('idle');
  });
  it('requires review for an unlisted header without treating a title or formula as an identity', async () => {
    const processor = TestBed.inject(ImagePreprocessingService);
    const controller = new AbortController();
    const geometry = { turn: 0, corners: null, contrast: true };
    const image = { blob: new Blob(['copy'], { type: 'image/jpeg' }), width: 800, height: 1000 };
    vi.spyOn(processor, 'process').mockResolvedValue(image);
    const decide = (text: string) => decidePage([{ ...line, text }], [], roster);
    const decision = decide('Bruno Salazar');
    expect(decision).toMatchObject({
      identity: { kind: 'unread' },
      masks: [],
      suggestions: [region],
    });
    const protect = (masks: (typeof region)[]) =>
      processor.protect(image, { ...decision, geometry, masks }, 1, controller.signal);
    expect(await protect([])).toMatchObject({ exposedName: false, pendingNameReview: true });
    expect(await protect([{ ...region, right: 0.2 }])).toMatchObject({ pendingNameReview: true });
    expect(await protect([region])).toMatchObject({ pendingNameReview: false });
    for (const text of [
      'Cálculo Diferencial',
      'Hallar dominio',
      'Bruno Salazar + x',
      'Bruno Salazar²',
    ]) {
      const page = await processor.protect(
        image,
        { ...decide(text), geometry },
        1,
        controller.signal,
      );
      expect(page.masks).toEqual([]);
      expect(page).toMatchObject({ pendingNameReview: false });
    }
  });
  it.each([
    ['Bruno Salazar.', 94],
    ['Bruno Salazar', 70],
    ['Bruno Salazar', 79],
    ['María del Carmen', 95],
    ['María de la Cruz.', 73],
    ['Ana María de la Cruz Pérez', 76],
    ['Salazar, Bruno', 78],
    ['Ana-María Pérez', 74],
    ['María O’Connor', 71],
  ] as const)('requests review only for %s at score %d', (text, confidence) => {
    const result = decidePage([], [{ ...line, text, confidence }], roster);
    expect(result).toMatchObject({
      possibleNameRegions: [region],
      masks: [],
      nameRegions: [],
      identity: { kind: 'unread' },
    });
    expect(result.studentHints).toBeUndefined();
  });
  it('does not treat connectors, operators or a weak reading as sufficient names', () => {
    for (const [text, confidence] of [
      ['Bruno Salazar', 69],
      ['María de la', 95],
      ['de la Cruz', 95],
      ['Bruno - Salazar', 95],
      ['Bruno Salazar + x', 95],
      ['Hallar el límite', 95],
      ['María del Carmen²', 95],
    ] as const) {
      expect(decidePage([{ ...line, text, confidence }], [], roster).possibleNameRegions).toEqual(
        [],
      );
    }
    expect(decidePage([{ ...line, text: 'Sol Díaz', confidence: 79 }], [], roster)).toMatchObject({
      masks: [],
      identity: { kind: 'unread' },
      possibleNameRegions: [region],
    });
  });

  it('keeps one actionable suggestion for nested readings, without covering adjacent text', () => {
    const text = 'Bruno Salazar';
    const row = { ...line, text };
    const inkBand = { ...region, top: 0.028, bottom: 0.063 };
    const detector = { ...row, region: { ...region, top: 0.02, bottom: 0.08 }, inkBand };
    const other = { ...row, region: { ...region, top: 0.09, bottom: 0.12 } };
    for (const decision of [
      decidePage([row], [detector, other], roster),
      decidePage([detector], [row, other], roster),
    ]) {
      expect(decision.suggestions).toEqual([inkBand, other.region]);
      expect(decision.masks).toEqual([]);
      expect(hasExposedName(decision.possibleNameRegions, [inkBand])).toBe(true);
      expect(hasExposedName(decision.possibleNameRegions, decision.suggestions)).toBe(false);
    }
  });
  it('interrumpe una lectura colgada y evita repetir la espera por cada hoja', async () => {
    vi.useFakeTimers();
    const stop = vi.fn();
    vi.stubGlobal(
      'Worker',
      class {
        terminate = stop;
        postMessage = vi.fn();
      },
    );
    const service = TestBed.inject(LocalVisionService);
    const read = () => service.read(new Blob(), 'lines', new AbortController().signal);
    const rejected = expect(read()).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(30001);
    await rejected;
    await expect(read()).rejects.toThrow();
    expect(stop).toHaveBeenCalledOnce();
    expect(service.state()).toBe('fallback');
  });
  it('corrobora el nombre repetido sin decidir la identidad ni ampliar la máscara al recuadro', async () => {
    const service = TestBed.inject(ImagePreprocessingService);
    const vision = TestBed.inject(LocalVisionService);
    vi.spyOn(vision, 'supported', 'get').mockReturnValue(true);
    const inkBand = { ...region, top: 0.04, bottom: 0.05 };
    const detected = { ...line, confidence: 74, inkBand };
    const other = { id: 'b', nombre: 'Alba Vega Rojas' };
    let current: typeof line & { inkBand?: typeof region } = detected;
    let conflict = false;
    vi.spyOn(vision, 'read').mockImplementation(async (_, mode) => ({
      hasInk: true,
      lines: mode === 'detect' ? [current] : [],
      wordGroups:
        mode === 'words' && conflict
          ? other.nombre.split(' ').map((text) => [{ ...line, text }])
          : [],
    }));
    const locate = (prior?: string, people = [...roster, other]) =>
      service.locate(
        { blob: new Blob(), width: 200, height: 300 },
        { corners: null, contrast: true, turn: 0 },
        people,
        new AbortController().signal,
        prior,
      );
    expect(await locate('a')).toMatchObject({
      masks: [inkBand],
      identity: { kind: 'unread' },
      review: true,
      suggestions: [inkBand],
    });
    expect((await locate()).masks).toEqual([]);
    expect((await locate('b')).masks).toEqual([]);
    expect((await locate('a', [...roster, { id: 'b', nombre: 'Sol Díaz' }])).masks).toEqual([]);
    conflict = true;
    expect(await locate('a')).toMatchObject({ studentHints: ['b'], masks: [] });
    conflict = false;
    for (const change of [
      { confidence: 69 },
      { text: 'Sol Díaz + 2' },
      { text: 'Sol Día' },
      { region: { ...region, top: 0.4, bottom: 0.45 } },
      { inkBand: undefined },
    ]) {
      current = { ...detected, ...change };
      expect((await locate('a')).masks).toEqual([]);
    }
  });

  it('usa el respaldo si el lector falla y retiene las propuestas si falla solo el detector', async () => {
    const service = TestBed.inject(ImagePreprocessingService);
    const vision = TestBed.inject(LocalVisionService);
    vi.spyOn(vision, 'supported', 'get').mockReturnValue(true);
    vi.spyOn(vision, 'read')
      .mockRejectedValueOnce(new Error('Invalid asset'))
      .mockResolvedValueOnce({ hasInk: true, lines: [{ ...line, confidence: 20 }] })
      .mockRejectedValueOnce(new Error('Invalid map'));
    const backup = vi.spyOn(service, 'read').mockResolvedValue([line]);
    const locate = () =>
      service.locate(
        { blob: new Blob(), width: 200, height: 300 },
        { corners: null, contrast: true, turn: 0 },
        roster,
        new AbortController().signal,
      );
    expect(await locate()).toMatchObject({ reader: 'fallback', review: true, masks: [region] });
    expect(await locate()).toMatchObject({
      reader: 'lines',
      review: true,
      masks: [],
      suggestions: [region],
    });
    expect(backup).toHaveBeenCalledOnce();
  });
});

describe('Roster matches on printed forms', () => {
  const names = [{ id: 'a', nombre: 'Mario Rodrigo Luna Pérez' }];
  const box = { left: 0.05, right: 0.62, top: 0.02, bottom: 0.08 };
  const inkBand = { ...box, top: 0.03, bottom: 0.07 };
  const detected = { text: 'Mario Rodrlgo Lun Pérez', confidence: 86, region: box, inkBand };

  it('reads long lines before small date fields without increasing the OCR budget', () => {
    const labels = Array.from({ length: 5 }, (_, i) => ({
      left: i * 0.08,
      right: i * 0.08 + 0.04,
      top: 0.001,
      bottom: 0.01,
    }));
    const header = prioritize([...labels, box]);
    expect(header).toHaveLength(3);
    expect(header[0]).toEqual(box);
  });

  it('separates a faint grid from ink without bridging a dark calculation', () => {
    const w = 240,
      h = 400;
    const crop = { left: 20 / w, right: 220 / w, top: 20 / h, bottom: 52 / h };
    const gray = new Uint8Array(w * h).fill(255);
    for (let y = 20; y < 52; y++) {
      for (let x = 30; x < 220; x += 15) gray[y * w + x] = 162;
      if ((y >= 27 && y <= 42) || y >= 47) gray.fill(55, y * w + 30, y * w + 200);
    }
    expect(isolatedInkBand(gray, w, h, crop)).toBeUndefined();
    expect(detectorBand(gray, w, h, crop)).toEqual({
      gain: 2,
      inkBand: { ...crop, top: 26 / h, bottom: 44 / h },
    });
    for (let y = 43; y < 47; y++) gray.fill(45, y * w + 60, y * w + 80);
    expect(detectorBand(gray, w, h, crop)).toEqual({ gain: 1, inkBand: undefined });
  });

  it('requires two quiet boundaries and excludes the adjacent computation', () => {
    const gray = new Uint8Array(200 * 300).fill(255);
    const crop = { left: 0.05, right: 0.75, top: 0, bottom: 0.08 };
    for (let y = 4; y < 18; y++) gray.fill(25, y * 200 + 14, y * 200 + 142);
    for (let y = 20; y < 24; y++) gray.fill(25, y * 200 + 14, y * 200 + 142);
    expect(isolatedInkBand(gray, 200, 300, crop)).toEqual({
      ...crop,
      top: 3 / 300,
      bottom: 19 / 300,
    });
    for (let y = 18; y < 20; y++) gray.fill(25, y * 200 + 14, y * 200 + 142);
    expect(isolatedInkBand(gray, 200, 300, crop)).toBeUndefined();
  });

  it('allows an extra middle name and a single OCR error with two complete anchors at the edge', () => {
    const roster = [{ id: 'a', nombre: 'Luna Pérez Mario' }];
    const extra = { ...detected, text: 'Mario Rodrigo Lun Pérez' };
    expect(decideVision([], [extra], roster)).toMatchObject({
      identity: { kind: 'unique', id: 'a' },
      masks: [inkBand],
      review: false,
    });
    const other = { id: 'b', nombre: 'Mario Luno Pérez' };
    expect(decideVision([], [extra], [...roster, other]).identity.kind).toBe('ambiguous');
    const email = {
      ...line,
      text: 'correo: ejemplo@example.invalid',
      region: { ...region, top: 0.12, bottom: 0.14 },
    };
    expect(decideVision([email], [extra], roster).identity.kind).toBe('unread');
  });

  it('rejects extra words next to calculations, in the body, or without sufficient name evidence', () => {
    const roster = [{ id: 'a', nombre: 'Mario Luna Pérez' }];
    for (const text of [
      'Mario Cálculo Luna Pérez',
      'Mario lim Luna Pérez',
      'Mario Rodrigo Lun Pérez + x',
      'Mario Rodrg Lun Péres',
      'Pedro Mario Luna Pérez',
      'Mario Luna Pérez Pedro',
      'Mario Rodrigo Pérez',
    ]) {
      expect(decideVision([], [{ ...detected, text }], roster)).toMatchObject({
        identity: { kind: 'unread' },
        masks: [],
      });
    }
    expect(
      decideVision(
        [],
        [
          {
            ...detected,
            text: 'Mario Rodrigo Luna Pérez',
            region: { ...box, top: 0.4, bottom: 0.46 },
          },
        ],
        roster,
      ).masks,
    ).toEqual([]);
    expect(
      decideVision(
        [],
        [{ ...detected, text: 'Mario Rodrigo Pérez' }],
        [{ id: 'a', nombre: 'Mario Pérez' }],
      ).masks,
    ).toEqual([]);
  });

  it('clamps the antialiasing margin to the page', () => {
    expect(rowMask({ left: 0, top: 0, right: 1, bottom: 1 }, 200, 300)).toEqual({
      left: 0,
      top: 0,
      right: 1,
      bottom: 1,
    });
    expect(rowMask({ left: 0.25, top: 0.25, right: 0.75, bottom: 0.75 }, 100, 100)).toEqual({
      left: 0.24,
      top: 0.24,
      right: 0.76,
      bottom: 0.76,
    });
  });

  it('covers the tilted ink as one editable zone while leaving neighboring rows intact', () => {
    const w = 240,
      h = 400;
    const gray = new Uint8Array(w * h).fill(255);
    const crop = { left: 20 / w, right: 220 / w, top: 20 / h, bottom: 52 / h };
    const offset = (x: number) => Math.round(-12 * ((x - 20) / 200 - 0.5));
    for (let x = 20; x < 220; x++) {
      for (let y = 24; y <= 47; y++) {
        if (y <= 25 || (y >= 29 && y <= 42) || y >= 46) gray[(y + offset(x)) * w + x] = 30;
      }
    }
    const zone = isolatedInkBand(gray, w, h, crop)!;
    const strips = paintRegions([zone]);
    expect(strips.length).toBeGreaterThan(1);
    for (let x = 20; x < 220; x++) {
      const r = strips.find((s) => s.left <= (x + 0.5) / w && s.right > (x + 0.5) / w)!;
      const upper = r.top * h - offset(x),
        lower = r.bottom * h - offset(x);
      expect(upper).toBeGreaterThanOrEqual(26);
      expect(upper).toBeLessThanOrEqual(29);
      expect(lower).toBeGreaterThanOrEqual(43);
      expect(lower).toBeLessThanOrEqual(46);
    }
    expect(hasExposedName([zone], strips.slice(1))).toBe(true);
    expect(hasExposedName([zone], strips)).toBe(false);
    expect(paintRegions([rotateMask(zone)])).toEqual(strips.map(rotateMask));
  });

  it('masks the isolated ink despite two OCR errors, even with a duplicate full-width reading', () => {
    const wide = {
      text: 'Otro Texto Manuscrito',
      confidence: 61,
      region: { ...box, left: 0, right: 1 },
    };
    const result = decideVision([wide], [detected], names);
    expect(result.identity).toEqual({ kind: 'unique', id: 'a' });
    expect(result.masks).toEqual([inkBand]);
    expect(hasExposedName(result.nameRegions, result.masks)).toBe(false);
    expect(hasExposedName(result.nameRegions, [])).toBe(true);
    const separate = { ...wide, region: { ...wide.region, top: 0.1, bottom: 0.13 } };
    expect(decideVision([separate], [detected], names).identity.kind).toBe('unread');
  });

  it('keeps identity ambiguous for similar enrollments and hides a shared name', () => {
    const other = { id: 'b', nombre: 'Mario Rodrigo Luno Pérez' };
    const result = decideVision([], [detected], [...names, other]);
    expect(result.identity.kind).toBe('ambiguous');
    expect(result.masks).toEqual([inkBand]);
  });

  it('rejects incomplete or mixed lines and never masks an unverified detector crop', () => {
    for (const text of ['Mario Pérez', 'Mario Toledo Sosa Pérez', 'Mario Rodrigo Luna Pérez x²']) {
      const result = decideVision([], [{ ...detected, text }], names);
      expect(result.identity.kind).toBe('unread');
      expect(result.masks).toEqual([]);
    }
    const unresolved = decideVision([], [{ ...detected, inkBand: undefined }], names);
    expect(unresolved.masks).toEqual([]);
    expect(hasExposedName(unresolved.nameRegions, unresolved.masks)).toBe(true);
  });
});

describe('Confirmación de la inscripción', () => {
  const person = { id: 'a', nombre: 'Luna Pérez Mario' };
  const detected = { ...line, text: 'Mario Rodrigo Luna Pérez', inkBand: region };

  it('mantiene la máscara pero nunca precarga una inscripción aproximada', () => {
    expect(decidePage([], [detected], [person]).identity).toEqual({ kind: 'unique', id: 'a' });
    const parts = person.nombre.split(' ');
    for (const [i, part] of parts.entries()) {
      for (const replacement of [part.slice(0, -1) + 'q', part.slice(0, 2) + part.slice(3)]) {
        const other = {
          id: 'b',
          nombre: parts.map((t, j) => (i === j ? replacement : t)).join(' '),
        };
        expect(decidePage([], [detected], [other])).toMatchObject({
          identity: { kind: 'unread' },
          studentHints: ['b'],
          masks: [region],
          review: true,
        });
        expect(decidePage([], [detected], [other, person]).identity.kind).not.toBe('unique');
      }
    }
  });

  it('exige la grafía de la nómina también en la lectura por renglón', () => {
    const expected = { id: 'a', nombre: 'Mario Peña Reyes' };
    const typo = { ...line, text: 'Reyes Mario Pena' };
    expect(decidePage([typo], [], [expected]).identity.kind).toBe('unread');
    expect(decidePage([{ ...typo, text: 'Reyes Mario Peña' }], [], [expected]).identity.kind).toBe(
      'unique',
    );
  });

  it('usa dos palabras completas y el antecedente solo para proteger una franja aislada', () => {
    const weak = { ...detected, confidence: 74, text: 'Mario Luna Péres' };
    const people = [person, { id: 'b', nombre: 'Marina Castro Díaz' }];
    expect(decidePage([], [weak], people).masks).toEqual([]);
    expect(repeatedNameBand([], [weak], people, 'a')).toBe(weak);
    expect(repeatedNameBand([], [weak], people, 'b')).toBeUndefined();
    expect(
      repeatedNameBand([], [weak], [...people, { id: 'c', nombre: weak.text }], 'a'),
    ).toBeUndefined();
    expect(
      repeatedNameBand([], [{ ...weak, text: 'Mario Luna Péres + 2' }], people, 'a'),
    ).toBeUndefined();
    expect(
      repeatedNameBand([], [{ ...weak, text: 'Mario Luno Péres' }], people, 'a'),
    ).toBeUndefined();
  });
});
