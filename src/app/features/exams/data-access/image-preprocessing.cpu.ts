export interface Point {
  x: number;
  y: number;
}
interface Rectangle {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
// Sloped names are a single undoable zone, painted in narrow rectangles.
export interface Mask extends Rectangle {
  readonly strips?: readonly Rectangle[];
}

export function paintRegions(masks: readonly Mask[]): Rectangle[] {
  return masks.flatMap((mask) => (mask.strips?.length ? mask.strips : [mask]));
}

export function rotateMask(mask: Mask): Mask {
  const rotate = (m: Rectangle): Rectangle => ({
    top: m.left,
    right: 1 - m.top,
    bottom: m.right,
    left: 1 - m.bottom,
  });
  const bounds = rotate(mask);
  return mask.strips ? { ...bounds, strips: mask.strips.map(rotate) } : bounds;
}
export interface Geometry {
  corners: readonly Point[] | null;
  turn: number;
  contrast: boolean;
}
export type ImageJob =
  | { kind: 'prepare'; blob: Blob; geometry: Geometry }
  | { kind: 'protect'; blob: Blob; masks: readonly Mask[]; contrast: boolean };
export type ProcessedPhoto = { blob: Blob; width: number; height: number };
export type ImageRequest = { id: number; job: ImageJob; wasmUrl: string };
export type ImageResponse = { id: number; result: ProcessedPhoto | null };

export const fullPage: readonly Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export function validCorners(points: readonly Point[]): boolean {
  return (
    points.length === 4 &&
    points.every(({ x, y }, i) => {
      const b = points[(i + 1) % 4],
        c = points[(i + 2) % 4];
      return (
        x >= 0 && x <= 1 && y >= 0 && y <= 1 && (b.x - x) * (c.y - y) - (b.y - y) * (c.x - x) > 0.03
      );
    })
  );
}

// Prefer the whole frame if the paper cannot be distinguished from its surround.
export function paperCorners(pixels: ImageData): readonly Point[] {
  const { width, height, data } = pixels;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 400));
  const luminance = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) / 256;
  };
  const surround = fullPage.map((p) => luminance(p.x * (width - 1), p.y * (height - 1)));
  // A shadow on the paper can have the same brightness as the table.
  // Keep the full frame when an edge contains appreciably brighter material.
  for (let i = 1; i < 20; i++) {
    const x = Math.round(((width - 1) * i) / 20),
      y = Math.round(((height - 1) * i) / 20);
    if (
      Math.max(
        luminance(x, 0),
        luminance(x, height - 1),
        luminance(0, y),
        luminance(width - 1, y),
      ) > 110
    )
      return fullPage;
  }
  const threshold = Math.max(116, Math.max(...surround) + 45);
  if (threshold > 230) return fullPage;
  const scores = [-Infinity, -Infinity, -Infinity, -Infinity];
  const corners = fullPage.map((p) => ({ ...p }));
  let count = 0,
    bright = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      count++;
      if (luminance(x, y) < threshold) continue;
      bright++;
      const u = x / (width - 1),
        v = y / (height - 1);
      const values = [-u - v, u - v, u + v, v - u];
      for (let i = 0; i < 4; i++)
        if (values[i] > scores[i]) {
          scores[i] = values[i];
          corners[i] = { x: u, y: v };
        }
    }
  }
  if (bright / count < 0.3 || !validCorners(corners)) return fullPage;
  return corners.map(({ x, y }, i) => ({
    x: Math.min(1, Math.max(0, x + (fullPage[i].x - 0.5) * 0.032)),
    y: Math.min(1, Math.max(0, y + (fullPage[i].y - 0.5) * 0.032)),
  }));
}

export function outputSize(w: number, h: number, q: readonly Point[]): [number, number] {
  if (!validCorners(q)) throw new Error('Encuadre inválido');
  const side = (a: number, b: number) =>
    Math.hypot((q[a].x - q[b].x) * (w - 1), (q[a].y - q[b].y) * (h - 1)) + 1;
  const width = Math.max(side(0, 1), side(3, 2)),
    height = Math.max(side(0, 3), side(1, 2));
  const scale = Math.min(1, Math.sqrt((w * h) / (width * height)));
  return [Math.floor(width * scale), Math.floor(height * scale)];
}
