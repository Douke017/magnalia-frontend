export interface WordBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
const heightOf = (p: WordBox) => p.bottom - p.top;

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const i = Math.floor(values.length / 2);
  return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2;
}

// Separate ink from slowly changing illumination in a bounded top strip.
function contrast(gray: Uint8Array, w: number, h: number) {
  const integral = new Uint32Array((w + 1) * (h + 1)),
    stride = w + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < w; x++) {
      sum += gray[y * w + x];
      integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + sum;
    }
  }
  const diff = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const t = Math.max(0, y - 8),
      b = Math.min(h, y + 9);
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - 8),
        r = Math.min(w, x + 9);
      const sum =
        integral[b * stride + r] -
        integral[b * stride + l] -
        integral[t * stride + r] +
        integral[t * stride + l];
      diff[y * w + x] = Math.max(0, Math.round(sum / ((r - l) * (b - t))) - gray[y * w + x]);
    }
  }
  return diff;
}

function components(diff: Uint8Array, w: number, h: number, level: number) {
  const seen = new Uint8Array(w * h),
    stack = new Int32Array(w * h);
  const result: (WordBox & { count: number })[] = [];
  for (let a = 0; a < diff.length; a++) {
    if (diff[a] < level || seen[a]) continue;
    let left = w,
      right = 0,
      top = h,
      bottom = 0,
      n = 1,
      count = 0;
    stack[0] = a;
    seen[a] = 1;
    while (n) {
      const idx = stack[--n],
        x = idx % w,
        y = Math.floor(idx / w);
      count++;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
      for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++)
        for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) {
          const ix = j * w + i;
          if (diff[ix] >= level && !seen[ix]) {
            seen[ix] = 1;
            stack[n++] = ix;
          }
        }
    }
    if (count >= 5 && bottom - top >= 3 && bottom - top <= 67 && right - left <= 110)
      result.push({ left, right, top, bottom, count });
    if (result.length > 900) return [];
  }
  return result;
}
function extend(a: WordBox, b: WordBox) {
  a.left = Math.min(a.left, b.left);
  a.right = Math.max(a.right, b.right);
  a.top = Math.min(a.top, b.top);
  a.bottom = Math.max(a.bottom, b.bottom);
}
// Recover faint strokes without crossing the midpoint between adjacent words.
function expand(row: WordBox[], faint: WordBox[], w: number) {
  return row.map((p, i) => {
    const h = heightOf(p);
    const l = Math.max(
      p.left - Math.round(0.65 * h),
      i ? Math.floor((row[i - 1].right + p.left) / 2) : 0,
    );
    const r = Math.min(
      p.right + Math.round(0.65 * h),
      i + 1 < row.length ? Math.floor((row[i + 1].left + p.right) / 2) : w,
    );
    const out = { ...p };
    for (const part of faint)
      if (
        part.left >= l &&
        part.right <= r &&
        part.top >= p.top - Math.round(0.2 * h) &&
        part.bottom <= p.bottom + Math.round(0.2 * h)
      )
        extend(out, part);
    return out;
  });
}

function groupWords(parts: readonly WordBox[], gap: number): WordBox[] {
  const groups: WordBox[] = [];
  for (const part of parts) {
    const prev = groups.at(-1);
    if (prev && part.left - prev.right < gap) extend(prev, part);
    else groups.push({ ...part });
  }
  return groups.filter((p) => p.right - p.left >= 27 && heightOf(p) >= 14);
}

// Pixel limits assume a 1280 px long edge. Reject noisy rows before running OCR.
export function headerWords(gray: Uint8Array, w: number, h: number): WordBox[] {
  if (w < 80 || h < 18 || w > 1280 || h > 280 || gray.length !== w * h) return [];
  const diff = contrast(gray, w, h);
  const parts = components(diff, w, h, 34).filter(
    (p) => p.left > 24 && p.count >= 10 && heightOf(p) >= 5 && heightOf(p) < 9 * (p.right - p.left),
  );
  const centers = parts
    .filter((p) => heightOf(p) >= 12 && p.count >= 16)
    .map((p) => Math.floor((p.top + p.bottom) / 2));
  const seen: number[] = [];
  for (const y of centers) {
    const near = centers.filter((c) => Math.abs(c - y) <= 12);
    if (near.length < 5) continue;
    const mid = Math.floor(median(near));
    if (mid > 196 || seen.some((c) => Math.abs(mid - c) < 17)) continue;
    seen.push(mid);
    if (seen.length > 2) break;
    const aligned = parts
      .filter((p) => Math.abs((p.top + p.bottom) / 2 - mid) <= 17 && p.right - p.left <= 90)
      .sort((a, b) => a.left - b.left);
    const defaultGap = 14;
    let row = groupWords(aligned, defaultGap);
    // A wider frame can shrink a space until two words merge. Retry
    // only an incomplete row, scaling the gap to the observed ink height.
    if (row.length === 2) {
      const gap = Math.max(9, Math.round(median(row.map(heightOf)) / 3));
      if (gap < defaultGap) row = groupWords(aligned, gap);
    }
    if (row.length < 3 || row.length > 6) continue;
    const unit = median(row.map(heightOf));
    if (
      row.some(
        (p, i) => heightOf(p) < 0.55 * unit || (i > 0 && p.left - row[i - 1].right > 2.2 * unit),
      )
    )
      continue;
    const ys = row.map((p) => (p.top + p.bottom) / 2);
    if (Math.max(...ys) - Math.min(...ys) > 0.8 * unit) continue;
    return expand(row, components(diff, w, h, 18), w);
  }
  return [];
}
