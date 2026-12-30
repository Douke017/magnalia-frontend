import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ImagePreprocessingService } from './image-preprocessing.service';
import { LocalVisionService } from './local-vision.service';
import { headerWords } from './vision-header';
import { suggestedStudents } from './vision-search';

const region = { left: 0.1, top: 0.1, right: 0.5, bottom: 0.15 };
const reading = (text: string, confidence = 90) => ({ text, confidence, region });
const views = (...words: string[]) => words.map((w) => [reading(w)]);
const roster = [
  { id: 'a', nombre: 'Mariana Solís Herrera' },
  { id: 'b', nombre: 'Manuel Pérez Torres' },
];

describe('Header word search', () => {
  it('accepts lowercase, accents, changed order and separate compatible views', () => {
    expect(suggestedStudents(views('solis', 'herrera', 'mariana'), roster)).toEqual(['a']);
    expect(suggestedStudents(views('MARIANA', 'Solis', 'otro'), roster)).toEqual(['a']);
    expect(suggestedStudents(views('mariana', 'herera', 'otro'), roster)).toEqual(['a']);
    expect(suggestedStudents(views('mariana', 'hexxera', 'otro'), roster)).toEqual(['a']);
    expect(suggestedStudents(views('marian', 'solis', 'herera'), roster)).toEqual(['a']);
  });
  it('never counts the same region twice and rejects short or non-text evidence', () => {
    expect(
      suggestedStudents(
        [[reading('mariana'), reading('herrera')], ...views('otra', 'cosa')],
        roster,
      ),
    ).toEqual([]);
    expect(suggestedStudents(views('mariana', 'mariana', 'mariana'), roster)).toEqual([]);
    expect(suggestedStudents(views('mariana', 'solis+', 'x=1'), roster)).toEqual([]);
    expect(
      suggestedStudents(
        [[reading('solis', 60)], [reading('mariana')], [reading('herrera', NaN)]],
        roster,
      ),
    ).toEqual([]);
    expect(suggestedStudents(views('mariana', 'solis'), roster)).toEqual([]);
  });
  it('keeps competing matches and never invents an enrollment', () => {
    const words = views('mariana', 'solis', 'herrera');
    expect(suggestedStudents(words, roster.slice(1))).toEqual([]);
    expect(
      suggestedStudents(words, [...roster, { id: 'c', nombre: 'Mariana Solís Ramos' }]),
    ).toEqual(['a', 'c']);
  });
  it('uses only bounded coherent headers', () => {
    const gray = new Uint8Array(400 * 140).fill(255);
    expect(headerWords(gray, 400, 140)).toEqual([]);
    for (const start of [50, 120, 190]) {
      for (let y = 34; y < 54; y++)
        for (let i = 0; i < 4; i++)
          gray.fill(30, y * 400 + start + i * 9, y * 400 + start + i * 9 + 3);
    }
    expect(headerWords(gray, 400, 140).map((r) => r.left)).toEqual([50, 120, 190]);
    expect(headerWords(gray, 401, 140)).toEqual([]);
  });
  it('only suggests, leaving identity, masks and review unchanged', async () => {
    const service = TestBed.inject(ImagePreprocessingService),
      vision = TestBed.inject(LocalVisionService);
    vi.spyOn(vision, 'supported', 'get').mockReturnValue(true);
    const read = vi.spyOn(vision, 'read').mockImplementation(async (_, mode) => ({
      hasInk: true,
      lines: [],
      wordGroups: mode === 'words' ? views('mariana', 'solis', 'herrera') : undefined,
    }));
    const image = { blob: new Blob(), width: 600, height: 800 },
      geo = { turn: 0, corners: null, contrast: true };
    const cancel = new AbortController();
    const locate = () => service.locate(image, geo, roster, cancel.signal);
    const first = await locate();
    expect(first).toMatchObject({
      identity: { kind: 'unread' },
      masks: [],
      review: true,
      studentHints: ['a'],
    });
    expect(read.mock.calls.map((c) => c[1])).toEqual(['lines', 'detect', 'words']);
    read.mockImplementation(async (_, mode) => {
      if (mode === 'words') throw new Error('unavailable');
      return { hasInk: true, lines: [] };
    });
    expect(await locate()).toEqual({ ...first, studentHints: [] });
    read.mockImplementation(async (_, mode) => {
      if (mode === 'words') cancel.abort();
      return { hasInk: true, lines: [] };
    });
    await expect(locate()).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('Optional word reader resilience', () => {
  it('skips a broken lookup but keeps reading lines on subsequent pages', async () => {
    const tasks: string[] = [];
    vi.stubGlobal(
      'Worker',
      class {
        onmessage?: (event: { data: unknown }) => void;
        terminate() {}
        postMessage({ id, type }: { id: number; type: string }) {
          tasks.push(type);
          const result = type === 'words' ? null : { lines: [], hasInk: true };
          queueMicrotask(() => this.onmessage?.({ data: { id, result } }));
        }
      },
    );
    const service = TestBed.inject(LocalVisionService);
    const signal = new AbortController().signal;
    try {
      await expect(service.read(new Blob(), 'words', signal)).rejects.toThrow();
      expect((await service.read(new Blob(), 'lines', signal)).hasInk).toBe(true);
      expect((await service.read(new Blob(), 'words', signal)).wordGroups).toEqual([]);
      expect(tasks).toEqual(['words', 'lines']);
    } finally {
      service.close();
      vi.unstubAllGlobals();
    }
  });
});

describe('Header spacing at different camera distances', () => {
  // Four strokes per word, with the same proportions at both scales.
  function row(scale: number, starts: number[]) {
    const width = 480;
    const gray = new Uint8Array(width * 160).fill(255);
    for (const start of starts) {
      for (let i = 0; i < 4; i++) {
        const x = Math.round((start + i * 10) * scale);
        for (let y = 30; y < 30 + Math.round(32 * scale); y++)
          gray.fill(30, y * width + x, y * width + x + Math.round(4 * scale));
      }
    }
    return headerWords(gray, width, 160).map((box) => box.left);
  }

  it('keeps words separated when an outer margin shrinks the interword gap', () => {
    const starts = [50, 98, 162];
    expect(row(1, starts)).toEqual(starts);
    expect(row(0.92, starts)).toEqual([46, 90, 149]);
  });

  it('preserves narrow spaces within words and leaves a valid first pass alone', () => {
    expect(row(1, [50, 92, 160])).toEqual([]);
    expect(row(1, [50, 97, 161, 225])).toEqual([50, 161, 225]);
  });
});
