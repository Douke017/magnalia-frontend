import { ConteoAsignacionesPipe } from './conteo-asignaciones.pipe';
import { EtiquetaSemestrePipe } from './etiqueta-semestre.pipe';

describe('Pipes compartidos', () => {
  it('EtiquetaSemestrePipe antepone Semestre sin duplicar el prefijo', () => {
    const pipe = new EtiquetaSemestrePipe();
    expect(pipe.transform('1-2026')).toBe('Semestre 1-2026');
    expect(pipe.transform('Semestre 2-2026')).toBe('Semestre 2-2026');
    expect(pipe.transform('')).toBe('');
    expect(pipe.transform(null)).toBe('');
    expect(pipe.transform(20261 as unknown as string)).toBe('');
  });

  it('ConteoAsignacionesPipe pluraliza correctamente el conteo de paralelos', () => {
    const pipe = new ConteoAsignacionesPipe();
    expect(pipe.transform(0)).toBe('0 paralelos asignados');
    expect(pipe.transform(1)).toBe('1 paralelo asignado');
    expect(pipe.transform(3)).toBe('3 paralelos asignados');
  });
});
