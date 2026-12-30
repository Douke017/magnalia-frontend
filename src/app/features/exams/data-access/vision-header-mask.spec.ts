import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { paintRegions, rotateMask } from './image-preprocessing.cpu';
import { ImagePreprocessingService } from './image-preprocessing.service';
import { LocalVisionService } from './local-vision.service';
import { isolatedHeaderMask } from './vision-header-mask';
import { matchesEntireHeader, needsHeaderReview } from './vision-search';

const width = 960;
const height = 1280;
const boxes = [60, 150, 240].map((left) => ({ left, right: left + 60, top: 40, bottom: 72 }));
const student = { id: '1', nombre: 'Mariana Solis Herrera' };
const views = (...text: string[]) =>
  text.map((word, i) =>
    [0, 1].map(() => ({
      text: word,
      confidence: 91,
      region: {
        left: boxes[i].left / width,
        right: boxes[i].right / width,
        top: 40 / height,
        bottom: 72 / height,
      },
    })),
  );

function header() {
  const gray = new Uint8Array(width * 280).fill(245);
  const stroke = (x: number, top: number, bottom: number) => {
    for (let y = top; y < bottom; y++) gray.fill(40, y * width + x, y * width + x + 3);
  };
  for (const { left } of boxes) for (let x = left; x < left + 58; x += 9) stroke(x, 40, 72);
  return { gray, stroke, mask: () => isolatedHeaderMask(gray, width, height, boxes) };
}

describe('Word-level protection', () => {
  it('follows descenders and leaves a separate calculation untouched', () => {
    const { stroke, mask } = header();
    stroke(80, 66, 79);
    stroke(160, 78, 110);
    const result = mask()!;
    const strips = paintRegions([result]);
    expect(strips.length).toBe(3);
    expect(strips[0].bottom * height).toBeGreaterThanOrEqual(79);
    expect(strips[1].bottom * height).toBeLessThan(78);
    expect(paintRegions([rotateMask(result)])).toEqual(strips.map(rotateMask));
  });
  it('refuses the entire action on intersecting ink, missing pixels or an empty band', () => {
    const { stroke, mask, gray } = header();
    stroke(160, 68, 122);
    expect(mask()).toBeUndefined();
    expect(isolatedHeaderMask(gray.slice(1), width, height, boxes)).toBeUndefined();
    expect(isolatedHeaderMask(gray.fill(255), width, height, boxes)).toBeUndefined();
    const side = header();
    side.stroke(56, 51, 60);
    expect(side.mask()).toBeUndefined();
  });
  it('flags text next to a formula for review without treating it as a name', () => {
    const mixed = views('Marxna', 'Solxs', 'x+2');
    expect(needsHeaderReview(mixed)).toBe(true);
    expect(matchesEntireHeader(mixed, student)).toBe(false);
    expect(needsHeaderReview(views('limite', 'x+2', '5+6'))).toBe(false);
  });
  it('requires an exact anchor and accounts for every roster word once', () => {
    expect(matchesEntireHeader(views('Herrera', 'Marinna', 'Solís'), student)).toBe(true);
    expect(matchesEntireHeader(views('Herera', 'Marinna', 'Solis'), student)).toBe(true);
    expect(matchesEntireHeader(views('Herera', 'Marinna', 'Sols'), student)).toBe(false);
    expect(matchesEntireHeader(views('Herrera', 'Mariana', 'Mariana'), student)).toBe(false);
    expect(matchesEntireHeader(views('Herrera', 'Mariana', 'limite'), student)).toBe(false);
    expect(matchesEntireHeader(views('Herrera', 'Mariana'), student)).toBe(false);
    const mixed = views('Herrera', 'Mariana', 'Solis');
    mixed[2][1].text = '5+1';
    expect(matchesEntireHeader(mixed, student)).toBe(false);
    const weak = views('Herrera', 'Mariana', 'Solis');
    weak[1].forEach((v) => (v.confidence = 65));
    expect(matchesEntireHeader(weak, student)).toBe(false);
  });
  it('keeps a single reversible protection separate from student selection and privacy confirmation', async () => {
    const service = TestBed.inject(ImagePreprocessingService);
    const vision = TestBed.inject(LocalVisionService);
    vi.spyOn(vision, 'supported', 'get').mockReturnValue(true);
    const mask = header().mask()!;
    let words = views('Herrera', 'Marinna', 'Solis');
    vi.spyOn(vision, 'read').mockImplementation(async (_, mode) => ({
      lines: [],
      hasInk: true,
      ...(mode === 'words' ? { wordGroups: words, isolatedHeader: mask } : {}),
    }));
    const locate = (roster = [student]) =>
      service.locate(
        { width, height, blob: new Blob() },
        { turn: 0, corners: null, contrast: true },
        roster,
        new AbortController().signal,
      );
    expect(await locate()).toMatchObject({
      masks: [mask],
      studentHints: ['1'],
      identity: { kind: 'unread' },
      review: true,
    });
    expect((await locate([student, { ...student, id: '2' }])).masks).toEqual([]);
    expect((await locate([{ id: '9', nombre: 'Samuel Torres Jimenez' }])).masks).toEqual([]);
    words = views('Herrera', 'Mariana', 'coseno');
    expect(await locate()).toMatchObject({ masks: [], studentHints: ['1'] });
  });
});
