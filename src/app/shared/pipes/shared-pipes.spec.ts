import { AssignmentCountPipe } from './assignment-count.pipe';
import { SemesterLabelPipe } from './semester-label.pipe';

describe('Shared pipes', () => {
  it('prefixes semester labels with Semestre only once', () => {
    const pipe = new SemesterLabelPipe();
    expect(pipe.transform('1-2026')).toBe('Semestre 1-2026');
    expect(pipe.transform('Semestre 2-2026')).toBe('Semestre 2-2026');
    expect(pipe.transform('')).toBe('');
    expect(pipe.transform(null)).toBe('');
    expect(pipe.transform(20261 as unknown as string)).toBe('');
  });

  it('pluralizes the section count correctly', () => {
    const pipe = new AssignmentCountPipe();
    expect(pipe.transform(0)).toBe('0 paralelos asignados');
    expect(pipe.transform(1)).toBe('1 paralelo asignado');
    expect(pipe.transform(3)).toBe('3 paralelos asignados');
  });
});
