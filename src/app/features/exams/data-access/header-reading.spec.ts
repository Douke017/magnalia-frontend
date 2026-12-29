import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ImagePreprocessingService } from './image-preprocessing.service';

const worker = vi.hoisted(() => ({
  setParameters: vi.fn(),
  recognize: vi.fn(),
  terminate: vi.fn(),
}));
vi.mock('tesseract.js', () => ({
  default: {
    createWorker: async () => worker,
    OEM: { LSTM_ONLY: 1 },
    PSM: { SPARSE_TEXT: 11, SINGLE_BLOCK: 6, SINGLE_LINE: 7 },
  },
}));

describe('Lectura local de la cabecera', () => {
  const image = { width: 600, height: 1000, blob: new Blob() };
  const geometry = { contrast: true, turn: 0, corners: null };
  const roster = [{ id: 'a', nombre: 'Prueba Local' }];
  const reading = (text: string, y0: number) => ({
    data: {
      blocks: [
        {
          paragraphs: [
            { lines: [{ text, confidence: 93, bbox: { x0: 20, x1: 200, y0, y1: y0 + 20 } }] },
          ],
        },
      ],
    },
  });
  const locate = (students = roster) =>
    TestBed.inject(ImagePreprocessingService).locate(
      image,
      geometry,
      students,
      new AbortController().signal,
    );
  afterEach(() => vi.resetAllMocks());

  it('usa la hoja completa una vez si el nombre sin rótulo es inequívoco', async () => {
    worker.recognize.mockResolvedValueOnce(reading('Prueba Local', 700));
    expect((await locate()).identity).toEqual({ kind: 'unique', id: 'a' });
    expect(worker.recognize).toHaveBeenCalledExactlyOnceWith(image.blob, {}, { blocks: true });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('conserva los indicios del pie, limita la segunda búsqueda y no tapa toda la franja', async () => {
    worker.recognize
      .mockResolvedValueOnce(reading('Correo: prueba@example.test', 850))
      .mockResolvedValueOnce(reading('Prueba Local', 20))
      .mockResolvedValueOnce(reading('Prueba Local', 20));
    const settings = await locate();
    expect(worker.recognize).toHaveBeenNthCalledWith(
      2,
      image.blob,
      {
        rectangle: { left: 0, top: 0, width: 600, height: 140 },
      },
      { blocks: true },
    );
    expect(settings.identity.kind).toBe('unread');
    expect(settings.masks).toMatchObject([
      { top: 0.845, bottom: 0.875 },
      { top: 0.015, bottom: 0.045 },
    ]);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('busca la inscripción aunque ya haya una máscara sobre el nombre parcial', async () => {
    worker.recognize
      .mockResolvedValueOnce(reading('Nombre: Prueba', 18))
      .mockResolvedValueOnce(reading('Nombre:', 40))
      .mockResolvedValueOnce(reading('Prueba Local', 20));

    const settings = await locate();
    expect(worker.recognize).toHaveBeenCalledTimes(3);
    expect(settings.identity).toEqual({ kind: 'unique', id: 'a' });
    expect(settings.masks).toMatchObject([
      { top: 0.013, bottom: 0.043 },
      { top: 0.035, bottom: 0.065 },
      { top: 0.015, bottom: 0.045 },
    ]);
  });

  it('no decide entre homónimos con una lectura adicional', async () => {
    worker.recognize
      .mockResolvedValueOnce(reading('Nombre: Prueba', 20))
      .mockResolvedValueOnce(reading('Prueba Local', 22));
    const settings = await locate([...roster, { id: 'b', nombre: 'Prueba Local' }]);
    expect(settings.identity.kind).toBe('ambiguous');
    expect(worker.recognize).toHaveBeenCalledTimes(2);
    expect(settings.masks).not.toHaveLength(0);
  });

  it('conserva las máscaras y exige selección manual si las lecturas se contradicen', async () => {
    worker.recognize
      .mockResolvedValueOnce(reading('Nombre: Otro', 18))
      .mockResolvedValueOnce(reading('Nombre:', 40))
      .mockResolvedValueOnce(reading('Prueba Local', 20));
    const settings = await locate();
    expect(settings.identity.kind).toBe('unread');
    expect(worker.recognize).toHaveBeenCalledTimes(3);
    expect(settings.masks).toHaveLength(3);
  });

  it('aísla el margen superior encima de TEMA/FECHA cuando el bloque de cabecera no detecta el nombre', async () => {
    const empty = { data: { blocks: [] } };
    worker.recognize
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(reading('TEMA FECHA Dia Mes Ano', 95))
      .mockResolvedValueOnce(reading('Prueba Local', 22));
    const settings = await locate();
    expect(worker.recognize).toHaveBeenNthCalledWith(
      3,
      image.blob,
      {
        rectangle: { left: 0, top: 0, width: 600, height: 85 },
      },
      { blocks: true },
    );
    expect(settings.identity).toEqual({ kind: 'unique', id: 'a' });
    expect(settings.masks).toMatchObject([{ top: 0.017, bottom: 0.047 }]);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
