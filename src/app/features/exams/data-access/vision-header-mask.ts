import type { Mask } from './image-preprocessing.cpu';
import type { WordBox } from './vision-header';

// Work at the header detector's 1280 px scale. Require a blank band on
// both sides of each word. The OCR crop itself may include the next line.
const RADIUS = 4;
const CLEAR_ROWS = 5;

export function isolatedHeaderMask(
  gray: Uint8Array,
  width: number,
  pageHeight: number,
  words: readonly WordBox[],
): Mask | undefined {
  if (words.length < 3 || words.length > 6 || width < 80 || Math.max(width, pageHeight) !== 1280)
    return;
  const height = Math.min(pageHeight, 280);
  if (gray.length !== width * height) return;

  function ink(x: number, y: number) {
    const i = y * width + x;
    const background =
      (gray[i - RADIUS] + gray[i + RADIUS] + gray[i - RADIUS * width] + gray[i + RADIUS * width]) /
      4;
    return background - gray[i] > 35;
  }

  function isolate(word: WordBox) {
    const left = word.left - RADIUS,
      right = word.right + RADIUS;
    const size = word.bottom - word.top;
    if (
      left < RADIUS ||
      right > width - RADIUS ||
      word.top < RADIUS + CLEAR_ROWS ||
      word.bottom > height - RADIUS - CLEAR_ROWS ||
      size < 14 ||
      right <= left
    )
      return;
    function clearRow(y: number) {
      for (let x = left; x < right; x++) if (ink(x, y)) return false;
      return true;
    }
    // Allow for descenders and adjacent ink. Never search across another row.
    function boundary(start: number, direction: -1 | 1) {
      let gap = 0;
      const limit = Math.ceil(size * 0.32) + CLEAR_ROWS;
      for (let offset = -Math.round(size * 0.2); offset <= limit; offset++) {
        const y = start + direction * offset;
        if (y < RADIUS || y >= height - RADIUS) return;
        gap = clearRow(y) ? gap + 1 : 0;
        if (gap === CLEAR_ROWS) return y - direction;
      }
      return;
    }
    const top = boundary(word.top, -1),
      bottom = boundary(word.bottom - 1, 1);
    if (top === undefined || bottom === undefined || bottom <= top) return;
    let rowsWithInk = 0;
    for (let y = top; y <= bottom; y++) {
      if (ink(left, y) || ink(right - 1, y)) return;
      if (!clearRow(y)) rowsWithInk++;
    }
    if (rowsWithInk < size / 2) return;
    return {
      left: left / width,
      right: right / width,
      top: top / pageHeight,
      bottom: (bottom + 1) / pageHeight,
    };
  }

  const strips = [];
  for (const word of words) {
    const strip = isolate(word);
    if (!strip || strip.bottom > 0.18) return;
    strips.push(strip);
  }
  // Store a single undoable action. Only the strips are painted.
  return {
    left: Math.min(...strips.map((s) => s.left)),
    right: Math.max(...strips.map((s) => s.right)),
    top: Math.min(...strips.map((s) => s.top)),
    bottom: Math.max(...strips.map((s) => s.bottom)),
    strips,
  };
}
