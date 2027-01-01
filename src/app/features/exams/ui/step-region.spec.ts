import { describe, expect, it } from 'vitest';
import { projectStepRegion, stepFrameInset } from './step-region';

describe('projectStepRegion', () => {
  const sample = { x: 100, y: 200, ancho: 500, alto: 150 };

  it('projects normalized 0..1000 coordinates accurately across 0, 90, 180, and 270 degree rotations', () => {
    expect(projectStepRegion(sample, 0)).toEqual({
      leftPct: 10,
      topPct: 20,
      widthPct: 50,
      heightPct: 15,
    });
    expect(projectStepRegion(sample, 1)).toEqual({
      leftPct: 65,
      topPct: 10,
      widthPct: 15,
      heightPct: 50,
    });
    expect(projectStepRegion(sample, 2)).toEqual({
      leftPct: 40,
      topPct: 65,
      widthPct: 50,
      heightPct: 15,
    });
    expect(projectStepRegion(sample, 3)).toEqual({
      leftPct: 20,
      topPct: 40,
      widthPct: 15,
      heightPct: 50,
    });
    expect(projectStepRegion(sample, 4)).toEqual(projectStepRegion(sample, 0));
  });

  it('returns null when region is absent or outside reliable bounds', () => {
    expect(projectStepRegion({ x: 0, y: 0, ancho: 1000, alto: 1000 })).toBeNull();
    expect(projectStepRegion({ ...sample, x: 1.5 })).toBeNull();
    expect(projectStepRegion({ ...sample, alto: 1 })).toBeNull();
    expect(projectStepRegion(null, 0)).toBeNull();
    expect(projectStepRegion(undefined, 1)).toBeNull();
    expect(projectStepRegion({ x: -1, y: 10, ancho: 100, alto: 50 }, 0)).toBeNull();
    expect(projectStepRegion({ x: 800, y: 10, ancho: 250, alto: 50 }, 0)).toBeNull();
    expect(projectStepRegion({ x: 10, y: 10, ancho: 0, alto: 50 }, 0)).toBeNull();
  });
});

describe('stepFrameInset', () => {
  it('scales display margins with the image and clips them at page edges after rotation', () => {
    const ink = { x: 10, y: 0, ancho: 500, alto: 125 };
    expect(stepFrameInset(projectStepRegion(ink)!, false)).toBe('0% -5% -10% -2%');
    expect(stepFrameInset(projectStepRegion(ink, 1)!, true)).toBe('-2% 0% -5% -10%');
    expect(stepFrameInset(projectStepRegion(ink, 2)!, false)).toBe('-10% -2% 0% -5%');
    expect(stepFrameInset(projectStepRegion(ink, 3)!, true)).toBe('-5% -10% -2% 0%');
  });
});
