import type { Mask } from './image-preprocessing.cpu';
import type { WordBox } from './vision-header';

// Work at the header detector's 1280 px scale. Require a blank band on
// both sides of each word. The OCR crop itself may include the next line.
const RADIUS = 4;
const CLEAR_ROWS = 5;

// For review only, trace a three-pixel corridor of paper between a descender
// and the next row. Each step can move one pixel vertically. Backtracking
// from a reachable edge prevents skipping over an intervening ink stroke.
function traceGap(
  left: number,
  right: number,
  word: WordBox,
  ink: (x: number, y: number) => boolean,
) {
  const radius = Math.round((word.bottom - word.top) * 0.2);
  const start = word.bottom - radius;
  const paths: Uint8Array[] = [];
  for (let x = left; x < right; x++) {
    const previous = paths.at(-1);
    const column = new Uint8Array(radius * 2 + 1);
    for (let i = 0; i < column.length; i++) {
      if (previous && !previous[i - 1] && !previous[i] && !previous[i + 1]) continue;
      const y = start + i;
      if (!ink(x, y - 1) && !ink(x, y) && !ink(x, y + 1)) column[i] = 1;
    }
    if (!column.includes(1)) return;
    paths.push(column);
  }
  const edge = new Array<number>(paths.length);
  let next: number | undefined;
  for (let i = paths.length - 1; i >= 0; i--) {
    const selected = nearestGap(paths[i], radius, next);
    if (selected === undefined) return;
    edge[i] = start + selected;
    next = selected;
  }
  return edge;
}

function nearestGap(column: Uint8Array, center: number, next?: number) {
  for (let delta = 0; delta <= center; delta++) {
    for (const y of [center - delta, center + delta]) {
      if (column[y] && (next === undefined || Math.abs(next - y) <= 1)) return y;
    }
  }
  return;
}

export function isolatedHeaderMask(
  gray: Uint8Array,
  width: number,
  pageHeight: number,
  words: readonly WordBox[],
): Mask | undefined {
  return headerZones(gray, width, pageHeight, words)?.isolatedHeader;
}

export function headerZones(
  gray: Uint8Array,
  width: number,
  pageHeight: number,
  words: readonly WordBox[],
): { isolatedHeader?: Mask; suggestedHeader?: Mask } | undefined {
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

  let traced = false;
  function isolate(word: WordBox): Mask[] | undefined {
    const left = word.left - RADIUS,
      right = word.right + RADIUS;
    const size = word.bottom - word.top;
    if (
      ![left, right, word.top, word.bottom].every(Number.isInteger) ||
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
    if (top === undefined) return;
    const contour =
      bottom === undefined && !traced && word.bottom + Math.round(size * 0.2) + 1 < height - RADIUS
        ? traceGap(left, right, word, ink)
        : undefined;
    const end = bottom ?? (contour && Math.max(...contour));
    if (end === undefined || end <= top || end + 1 > 0.18 * pageHeight) return;
    let rowsWithInk = 0;
    for (let y = top; y <= end; y++) {
      if (ink(left, y) || ink(right - 1, y)) return;
      if (!clearRow(y)) rowsWithInk++;
    }
    if (rowsWithInk < size / 2) return;
    if (!contour)
      return [
        {
          left: left / width,
          right: right / width,
          top: top / pageHeight,
          bottom: (end + 1) / pageHeight,
        },
      ];
    traced = true;
    const pieces: Mask[] = [];
    for (let i = 0; i < contour.length;) {
      const from = i;
      while (i < contour.length && contour[i] === contour[from]) i++;
      pieces.push({
        left: (left + from) / width,
        right: (left + i) / width,
        top: top / pageHeight,
        bottom: contour[from] / pageHeight,
      });
    }
    return pieces;
  }

  const strips = [];
  for (const word of words) {
    const strip = isolate(word);
    if (!strip) return;
    strips.push(...strip);
  }
  // Store a single undoable action. Only the strips are painted.
  const mask = {
    left: Math.min(...strips.map((s) => s.left)),
    right: Math.max(...strips.map((s) => s.right)),
    top: Math.min(...strips.map((s) => s.top)),
    bottom: Math.max(...strips.map((s) => s.bottom)),
    strips,
  };
  return traced ? { suggestedHeader: mask } : { isolatedHeader: mask };
}
