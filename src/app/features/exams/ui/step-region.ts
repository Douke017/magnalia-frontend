import type { StepRegion } from '../data-access/exams-contract.types';

export interface ProjectedStepRegion {
  readonly leftPct: number;
  readonly topPct: number;
  readonly widthPct: number;
  readonly heightPct: number;
}

export function isReliableStepRegion(region: StepRegion | null | undefined): region is StepRegion {
  if (!region) return false;
  const { x, y, ancho, alto } = region;
  return (
    Number.isSafeInteger(x) &&
    Number.isSafeInteger(y) &&
    Number.isSafeInteger(ancho) &&
    Number.isSafeInteger(alto) &&
    x >= 0 &&
    y >= 0 &&
    ancho >= 10 &&
    alto >= 8 &&
    (ancho < 1000 || alto < 1000) &&
    x + ancho <= 1000 &&
    y + alto <= 1000
  );
}

export function projectStepRegion(
  region: StepRegion | null | undefined,
  quarterTurns = 0,
): ProjectedStepRegion | null {
  if (!isReliableStepRegion(region)) return null;
  const turns = ((quarterTurns % 4) + 4) % 4;
  const { x, y, ancho, alto } = region;
  switch (turns) {
    case 1:
      return {
        leftPct: (1000 - (y + alto)) / 10,
        topPct: x / 10,
        widthPct: alto / 10,
        heightPct: ancho / 10,
      };
    case 2:
      return {
        leftPct: (1000 - (x + ancho)) / 10,
        topPct: (1000 - (y + alto)) / 10,
        widthPct: ancho / 10,
        heightPct: alto / 10,
      };
    case 3:
      return {
        leftPct: y / 10,
        topPct: (1000 - (x + ancho)) / 10,
        widthPct: alto / 10,
        heightPct: ancho / 10,
      };
    default:
      return {
        leftPct: x / 10,
        topPct: y / 10,
        widthPct: ancho / 10,
        heightPct: alto / 10,
      };
  }
}

// Keep the measured box intact. Add context to the visible frame only.
// CSS insets are relative to the box, while the margins refer to the sheet.
export function stepFrameInset(box: ProjectedStepRegion, sideways: boolean): string {
  const { leftPct, topPct, widthPct, heightPct } = box;
  const xMargin = sideways ? 1.25 : 2.5;
  const yMargin = sideways ? 2.5 : 1.25;
  const inset = (space: number, margin: number, extent: number) =>
    `${(-100 * Math.min(Math.max(space, 0), margin)) / extent}%`;
  return [
    inset(topPct, yMargin, heightPct),
    inset(100 - leftPct - widthPct, xMargin, widthPct),
    inset(100 - topPct - heightPct, yMargin, heightPct),
    inset(leftPct, xMargin, widthPct),
  ].join(' ');
}

// Scroll only the image viewport. Moving the dialog would hide the editing controls.
export function centerStepRegion(viewport: HTMLElement, marker: HTMLElement): void {
  const frame = viewport.getBoundingClientRect();
  const box = marker.getBoundingClientRect();
  viewport.scrollLeft += box.left + box.width / 2 - frame.left - viewport.clientWidth / 2;
  viewport.scrollTop += box.top + box.height / 2 - frame.top - viewport.clientHeight / 2;
}
