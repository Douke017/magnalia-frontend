import type { Mask } from './image-preprocessing.cpu';

export type PhotoWarning = 'blank' | 'dark' | 'blurred';
export const qualityMessage: Record<PhotoWarning, string> = {
  blank: 'Se distinguen pocos trazos. Comprueba que sea la hoja correcta.',
  dark: 'Hay zonas oscuras. Revisa la luz y las sombras.',
  blurred: 'La foto podría estar desenfocada. Comprueba los signos pequeños.',
};

export function grayscale(pixels: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(pixels.length / 4);
  for (let i = 0; i < gray.length; i++) {
    const offset = i * 4;
    gray[i] = (77 * pixels[offset] + 150 * pixels[offset + 1] + 29 * pixels[offset + 2]) >> 8;
  }
  return gray;
}

// Advisory only. A short answer, graph paper and an out-of-focus image can look alike.
export function assessQuality(
  gray: Uint8Array,
  width: number,
  height: number,
): PhotoWarning | undefined {
  let dark = 0,
    edges = 0,
    energy = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (gray[i] < 85) dark++;
      if (Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + width] - gray[i - width]) < 15)
        continue;
      edges++;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      energy += lap * lap;
    }
  }
  if (dark > width * height * 0.22) return 'dark';
  if (edges < Math.max(8, width * height * 0.0004)) return 'blank';
  if (energy / edges < 75) return 'blurred';
  return undefined;
}

export function edgeDistance(r: Mask): number {
  const center = (r.top + r.bottom) / 2;
  return Math.min(center, 1 - center);
}

// Coordinates refer to the rectified, upright page. Keep boxes tight vertically.
export function lineRegions(gray: Uint8Array, w: number, h: number): Mask[] {
  const boxes: Mask[] = [];
  let first = -1,
    last = -1,
    left = w,
    right = 0;
  const gap = Math.max(1, Math.round((2 * h) / 960));
  function finish() {
    if (first >= 0 && last - first >= 3 && last - first < h * 0.12 && right - left >= w * 0.035) {
      boxes.push({
        left: left / w,
        top: first / h,
        right: (right + 1) / w,
        bottom: (last + 1) / h,
      });
    }
    first = -1;
    left = w;
    right = 0;
  }
  for (let y = 0; y < h; y++) {
    let lo = w,
      hi = 0,
      n = 0;
    for (let x = 0; x < w; x++) {
      if (gray[y * w + x] >= 160) continue;
      lo = Math.min(lo, x);
      hi = x;
      n++;
    }
    if (n >= 2 && n < w * 0.85) {
      if (first < 0) first = y;
      last = y;
      left = Math.min(left, lo);
      right = Math.max(right, hi);
    } else if (y - last > gap) finish();
  }
  finish();
  return prioritize(boxes);
}

export function prioritize(boxes: Mask[]): Mask[] {
  const ordered = boxes.sort((a, b) => edgeDistance(a) - edgeDistance(b));
  // A date field can contain several tiny labels closer to the paper edge
  // than the name. Reserve the first reads for lines long enough for a name.
  const top = ordered.filter((b) => b.top < 0.18);
  const longLine = (r: Mask) => r.right - r.left >= 0.18;
  const header = [...top.filter(longLine), ...top.filter((r) => !longLine(r))];
  const bottom = ordered.filter((b) => b.bottom > 0.85);
  const body = ordered.filter((b) => b.top >= 0.18 && b.bottom <= 0.85);
  return [...header.slice(0, 3), ...bottom.slice(0, 2), ...body.slice(0, 2)];
}

// Approximate DB polygons with axis-aligned connected regions. They are OCR
// crops only. A map threshold is not permission to erase a bounding rectangle.
export function detectedRegions(prob: Float32Array, w: number, h: number): Mask[] {
  if (w * h !== prob.length || w * h > 960 * 960) throw new Error('Invalid detection map');
  const used = new Uint8Array(prob.length);
  const queue = new Int32Array(prob.length);
  const regions: Mask[] = [];
  for (let start = 0; start < prob.length; start++) {
    if (used[start] || !(prob[start] > 0.2)) continue;
    let left = w,
      right = 0,
      top = h,
      bottom = 0,
      score = 0,
      count = 1;
    queue[0] = start;
    used[start] = 1;
    const visit = (index: number) => {
      if (!used[index] && prob[index] > 0.2) {
        used[index] = 1;
        queue[count++] = index;
      }
    };
    for (let i = 0; i < count; i++) {
      const j = queue[i],
        x = j % w,
        y = Math.floor(j / w);
      score += prob[j];
      left = Math.min(x, left);
      right = Math.max(x + 1, right);
      top = Math.min(y, top);
      bottom = Math.max(y + 1, bottom);
      if (x) visit(j - 1);
      if (x + 1 < w) visit(j + 1);
      if (y) visit(j - w);
      if (y + 1 < h) visit(j + w);
    }
    const width = right - left,
      height = bottom - top;
    if (width < 6 || height < 3 || height > h * 0.12 || score / count < 0.4) continue;
    const pad = (1.4 * width * height) / (2 * (width + height));
    regions.push({
      left: Math.max(0, (left - pad) / w),
      right: Math.min(1, (right + pad) / w),
      top: Math.max(0, (top - pad) / h),
      bottom: Math.min(1, (bottom + pad) / h),
    });
  }
  return prioritize(regions);
}

// The downsampled projection can omit antialiased edges. Keep OCR crops
// unchanged and include a one-cell border only on the protected copy.
export function rowMask(r: Mask, w: number, h: number): Mask {
  return {
    left: Math.max(0, r.left - 1 / w),
    right: Math.min(1, r.right + 1 / w),
    top: Math.max(0, r.top - 1 / h),
    bottom: Math.min(1, r.bottom + 1 / h),
  };
}

// Light grid lines can merge handwriting with printed rules. Keep the
// conservative band when available, then try a contrast-adjusted projection
// on long margin crops only. Never erase a box without distinct separators.
export function detectorBand(gray: Uint8Array, w: number, h: number, region: Mask) {
  const normal = isolatedInkBand(gray, w, h, region);
  if (normal?.strips || edgeDistance(region) >= 0.16 || region.right - region.left < 0.18)
    return { inkBand: normal, gain: 1 };
  const gain = 2;
  const inkBand = normal ?? isolatedInkBand(gray, w, h, region, gain);
  return { inkBand, gain: inkBand ? gain : 1 };
}

// A detector crop has padding for recognition. Require separate whitespace
// boundaries before using any of it to hide text next to a formula.
export function isolatedInkBand(
  gray: Uint8Array,
  w: number,
  h: number,
  region: Mask,
  gain = 1,
): Mask | undefined {
  const threshold = 127.5 + (170 - 127.5) / gain;
  const left = Math.floor(region.left * w),
    right = Math.ceil(region.right * w);
  const top = Math.floor(region.top * h),
    bottom = Math.ceil(region.bottom * h);
  const height = bottom - top;
  if (height < 8 || right - left < height * 3 || height > h * 0.09) return;
  const width = right - left;
  const ink = new Uint16Array(height);
  const shift = (x: number, rise: number) => Math.round(rise * (x / width - 0.5));
  // Search for blank separators parallel to the handwriting. A horizontal
  // rectangle alone can intersect both the printed form and the next exercise.
  function project(rise: number) {
    ink.fill(0);
    for (let x = 0; x < width; x++) {
      const offset = shift(x, rise);
      for (let y = 0; y < height; y++) {
        const row = y - offset;
        if (row >= 0 && row < height && gray[(top + y) * w + left + x] < threshold) ink[row]++;
      }
    }
    const middle = Math.floor(height / 2);
    const quiet = Math.floor(width * 0.003);
    let start = middle,
      end = middle;
    while (start > 0 && (ink[start] > quiet || ink[start - 1] > quiet)) start--;
    while (end < height - 1 && (ink[end] > quiet || ink[end + 1] > quiet)) end++;
    if (start === 0 || end === height - 1 || end - start < height * 0.4) return;
    // Both sides of the text must be inside the observed crop.
    const drift = Math.ceil(Math.abs(rise) / 2);
    if (start <= drift || end + drift + 1 >= height) return;
    let count = 0;
    for (let i = start; i <= end; i++) count += ink[i];
    return { start, end, rise, density: count / (end - start + 1) };
  }
  const straight = project(0);
  if (straight)
    return { ...region, top: (top + straight.start) / h, bottom: (top + straight.end + 1) / h };
  let best: ReturnType<typeof project>;
  const bound = Math.min(height * 0.6, width * 0.14);
  for (let rise = 2; rise <= bound; rise += 2) {
    for (const delta of [rise, -rise]) {
      const candidate = project(delta);
      if (candidate && (!best || candidate.density > best.density)) best = candidate;
    }
  }
  if (!best) return;
  const { rise, start, end } = best;
  const strips: Mask[] = [];
  // Merge consecutive columns with equal offsets. The editor and encoder use
  // exactly these same rectangles, in normalized coordinates.
  for (let x = 0; x < width;) {
    const offset = shift(x, rise);
    let next = x + 1;
    while (next < width && shift(next, rise) === offset) next++;
    strips.push({
      left: (left + x) / w,
      right: (left + next) / w,
      top: (top + start + offset - 1) / h,
      bottom: (top + end + offset + 2) / h,
    });
    x = next;
  }
  return {
    left: left / w,
    right: right / w,
    top: Math.min(...strips.map((s) => s.top)),
    bottom: Math.max(...strips.map((s) => s.bottom)),
    strips,
  };
}
