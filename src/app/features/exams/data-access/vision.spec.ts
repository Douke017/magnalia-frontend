import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { LocalVisionService } from './local-vision.service';
import { ImagePreprocessingService } from './image-preprocessing.service';
import { decideVision, hasExposedName } from './vision-policy';
import { decodeLine } from './vision-reader';
import {
  assessQuality,
  detectedRegions,
  lineRegions,
  prioritize,
  isolatedInkBand,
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
