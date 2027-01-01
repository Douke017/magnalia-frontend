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
