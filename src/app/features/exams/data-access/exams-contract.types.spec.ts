import { describe, expect, it } from 'vitest';
import { formatProcessingIssue, formatProvisionalScore, type Phase1BookletDetail, type ProcessingIssueCode } from './exams-contract.types';

describe('Mensajes de procesamiento', () => {
  const describeIssue = (codigo: ProcessingIssueCode, reintentable = false) =>
    formatProcessingIssue({ codigo, mensaje: 'detalle técnico', reintentable });

  it('identifica el semestre sin atribuirle un fallo al proveedor', () => {
    const issue = describeIssue('SEMESTRE_NO_VIGENTE', true);
    expect(issue.title).toContain('otro semestre');
    expect(issue.message).toContain('semestre vigente');
    expect(issue.message).not.toMatch(/modelo|reintentar|tiempo/i);
  });

  it('distingue un fallo interno del proveedor y evita suponer que venció un plazo', () => {
    expect(describeIssue('ERROR_INTERNO').title).toContain('interno');
    expect(describeIssue('PROVEEDOR_NO_DISPONIBLE').title).toContain('modelo');
    expect(describeIssue('DEPENDENCIA_TEMPORAL', true).message).not.toMatch(/tiempo|remoto/i);
  });

  it('no promete reintentos agotados ni muestra detalles técnicos', () => {
    const codes = ['PROVEEDOR_NO_DISPONIBLE', 'COMPILACION_FALLIDA', 'DEPENDENCIA_TEMPORAL'] as const;
    for (const code of codes) {
      expect(describeIssue(code).message).not.toMatch(/puedes|reintentar|detalle técnico/i);
    }
  });
});

describe('Puntaje provisional de la resolución', () => {
  const pending: NonNullable<Phase1BookletDetail['valoracionPorResultado']> = {
    cuadernilloVersion: 1, referenciaVersion: '1', puntajeMaximo: 21, subtotal: null,
    items: [{
      ejercicio: '1', ejercicioId: '1', estado: 'PENDIENTE', puntajeMaximo: 21, puntos: null,
      motivo: 'Lectura dudosa', resultadoEsperado: null, resultadoLeido: null, evidencia: null,
    }],
  };

  it('muestra cero provisional incluso cuando ningún inciso se pudo verificar', () => {
    expect(formatProvisionalScore(pending)).toBe('0/21 puntos');
    expect(pending.items[0].puntos).toBeNull();
  });

  it('evita inventar una escala o una nota cuando falta la ponderación', () => {
    expect(formatProvisionalScore({ ...pending, items: [] })).toBeNull();
    expect(formatProvisionalScore({ ...pending, items: [{ ...pending.items[0], puntajeMaximo: null }] })).toBeNull();
    expect(formatProvisionalScore({ ...pending, puntajeMaximo: null, subtotal: { puntos: 14, puntajeMaximo: 18.2 } })).toBe('14 puntos');
    expect(formatProvisionalScore(null)).toBeNull();
  });
});
