import { TestBed } from '@angular/core/testing';
import type {
  EjercicioReferencia,
  IncidenciaProceso,
  ObservacionFase1,
} from '../../data-access/examenes-contract.types';
import { ObservacionesRevisionPanelComponent } from './observaciones-revision-panel.component';

describe('ObservacionesRevisionPanelComponent', () => {
  function crearPanel() {
    const fixture = TestBed.createComponent(ObservacionesRevisionPanelComponent);
    fixture.componentRef.setInput('estado', 'LISTO');
    fixture.componentRef.setInput('observaciones', []);
    fixture.componentRef.setInput('puntajeEstimado', null);
    fixture.componentRef.setInput('puntajeMaximo', 100);
    return fixture;
  }

  it('diferencia las categorías y contrasta cada ejercicio con su propia referencia', () => {
    const fixture = crearPanel();
    const observaciones: readonly ObservacionFase1[] = [
      {
        ejercicio: '1',
        pagina: 2,
        paso: 1,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'Se perdió el signo menos al dividir.',
      },
      {
        ejercicio: '1',
        pagina: 3,
        paso: 4,
        categoria: 'DUDA_DE_LECTURA',
        detalle: 'El exponente no se distingue.',
      },
      {
        ejercicio: 'Ejercicio B',
        pagina: 3,
        paso: 1,
        categoria: 'PROCEDIMIENTO_POR_REVISAR',
        detalle: 'Se usó un método alternativo.',
      },
    ];
    const referencia: readonly EjercicioReferencia[] = [
      { ejercicio: 'Ejercicio B', pasos: [{ numero: 1, latex: 'y=3' }] },
      { ejercicio: 'Ejercicio 1', pasos: [{ numero: 2, latex: 'x=-1' }] },
    ];
    const paginas: number[] = [];
    fixture.componentInstance.seleccionarPagina.subscribe((pagina) => paginas.push(pagina));
    fixture.componentRef.setInput('observaciones', observaciones);
    fixture.componentRef.setInput('referencia', referencia);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const categorias = Array.from(panel.querySelectorAll('.estado-badge'), (el) =>
      el.textContent?.trim(),
    );
    expect(categorias).toEqual([
      'Error sustentado',
      'Duda de lectura',
      'Procedimiento por revisar',
    ]);
    const ejercicios = Array.from(panel.querySelectorAll('.ejercicio'));
    expect(ejercicios[0].textContent).toContain('Página 3 · Paso 4');
    expect(ejercicios[0].textContent).toContain('El exponente no se distingue.');
    expect(ejercicios[0].querySelector('details code')?.textContent).toBe('x=-1');
    expect(ejercicios[1].querySelector('details code')?.textContent).toBe('y=3');
    const accion = ejercicios[0].querySelectorAll('button')[1];
    expect(accion.getAttribute('aria-label')).toBe(
      'Ver página 3, paso 4, 1 (Duda de lectura)',
    );
    accion.click();
    expect(paginas).toEqual([3]);
  });

  it('muestra cada referencia equivalente con su etiqueta y números de paso', () => {
    const fixture = crearPanel();
    const referencia: readonly EjercicioReferencia[] = [
      { ejercicio: 'Ejercicio 1', pasos: [{ numero: 1, latex: 'x=2' }] },
      { ejercicio: 'Problema 1', pasos: [{ numero: 1, latex: 'x=3' }] },
      { ejercicio: 'Ejercicio 2', pasos: [{ numero: 1, latex: 'y=2' }] },
    ];
    fixture.componentRef.setInput('observaciones', [
      {
        ejercicio: '1',
        pagina: 2,
        paso: 1,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'Se perdió el signo menos al dividir.',
      },
    ] satisfies ObservacionFase1[]);
    fixture.componentRef.setInput('referencia', referencia);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.querySelector('.ejercicio h3')?.textContent?.trim()).toBe('1');
    expect(panel.querySelector('.referencia-ausente')).toBeNull();

    const leerSoluciones = () =>
      Array.from(panel.querySelectorAll('details'), (solucion) => {
        if (!solucion.open) solucion.querySelector('summary')?.click();
        expect(solucion.open).toBe(true);
        return {
          titulo: solucion.querySelector('summary')?.textContent?.trim(),
          pasos: Array.from(solucion.querySelectorAll('li'), (paso) => [
            paso.querySelector('strong')?.textContent?.trim(),
            paso.querySelector('code')?.textContent?.trim(),
          ]),
        };
      });
    const esperadas = [
      { titulo: 'Solución de referencia · Ejercicio 1', pasos: [['Paso 1', 'x=2']] },
      { titulo: 'Solución de referencia · Problema 1', pasos: [['Paso 1', 'x=3']] },
    ];
    expect(leerSoluciones()).toEqual(esperadas);

    fixture.componentRef.setInput('referencia', [
      ...referencia,
      { ejercicio: '1', pasos: [{ numero: 3, latex: 'x=-1' }] },
    ]);
    fixture.detectChanges();

    expect(leerSoluciones()).toEqual([
      ...esperadas,
      { titulo: 'Solución de referencia · 1', pasos: [['Paso 3', 'x=-1']] },
    ]);
  });

  it('abre la referencia con título descriptivo y conserva la identidad del subinciso', () => {
    const fixture = crearPanel();
    fixture.componentRef.setInput('observaciones', [
      {
        ejercicio: '5',
        pagina: 3,
        paso: 31,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'La evaluación de referencia da f(3) = -31.',
      },
    ] satisfies ObservacionFase1[]);
    fixture.componentRef.setInput('referencia', [
      {
        ejercicio: 'Ejercicio 5: Continuidad de función a trozos en todo R',
        pasos: [{ numero: 3, latex: 'f(3)=-31' }],
      },
      { ejercicio: 'Inciso 5a. Límites laterales', pasos: [{ numero: 1, latex: 'x=2' }] },
    ] satisfies EjercicioReferencia[]);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const [solucion] = panel.querySelectorAll('details');
    expect(panel.querySelectorAll('details')).toHaveLength(1);
    expect(panel.querySelector('.ejercicio h3')?.textContent?.trim()).toBe('5');
    expect(solucion.querySelector('summary')?.textContent?.trim()).toBe(
      'Solución de referencia · Ejercicio 5: Continuidad de función a trozos en todo R',
    );
    solucion.querySelector('summary')!.click();
    expect(solucion.open).toBe(true);
    expect(solucion.querySelector('code')?.textContent).toBe('f(3)=-31');
  });

  it('muestra una sola referencia por ejercicio y subinciso numérico', () => {
    const fixture = crearPanel();
    const casos = [
      { ejercicio: '5', etiqueta: '5. Continuidad', latex: 'f(3)=10' },
      { ejercicio: '5a', etiqueta: 'Inciso 5a. Límites laterales', latex: 'f(3)=20' },
      { ejercicio: '5.1', etiqueta: 'Ejercicio 5.1: Rama izquierda', latex: 'f(3)=30' },
      { ejercicio: '5.2', etiqueta: 'Problema 5.2. Rama derecha', latex: 'f(3)=40' },
    ];
    fixture.componentRef.setInput(
      'observaciones',
      casos.map(({ ejercicio }, index): ObservacionFase1 => ({
        ejercicio,
        pagina: 3,
        paso: index + 1,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'Revisar el resultado.',
      })),
    );
    fixture.componentRef.setInput(
      'referencia',
      casos.map(({ etiqueta, latex }): EjercicioReferencia => ({
        ejercicio: etiqueta,
        pasos: [{ numero: 1, latex }],
      })),
    );
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const grupos = Array.from(panel.querySelectorAll('.ejercicio'), (grupo) => ({
      ejercicio: grupo.querySelector('h3')?.textContent?.trim(),
      soluciones: Array.from(grupo.querySelectorAll('details'), (solucion) => ({
        etiqueta: solucion.querySelector('summary')?.textContent?.trim(),
        latex: solucion.querySelector('code')?.textContent?.trim(),
      })),
    }));
    expect(grupos).toEqual(
      casos.map(({ ejercicio, etiqueta, latex }) => ({
        ejercicio,
        soluciones: [{ etiqueta: `Solución de referencia · ${etiqueta}`, latex }],
      })),
    );
  });

  it('mantiene cerrado el segundo desplegable al retirar una referencia con el mismo rótulo', () => {
    const fixture = crearPanel();
    const primera: EjercicioReferencia = {
      ejercicio: 'Ejercicio 1',
      pasos: [{ numero: 1, latex: 'x=-1' }],
    };
    const segunda: EjercicioReferencia = {
      ejercicio: 'Ejercicio 1',
      pasos: [{ numero: 1, latex: 'x=3' }],
    };
    fixture.componentRef.setInput('observaciones', [
      {
        ejercicio: '1',
        pagina: 2,
        paso: 1,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'Revisar el signo.',
      },
    ] satisfies ObservacionFase1[]);
    fixture.componentRef.setInput('referencia', [primera, segunda]);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const [primerDetalle, segundoDetalle] = panel.querySelectorAll('details');
    primerDetalle.querySelector('summary')!.click();
    expect(primerDetalle.open).toBe(true);
    expect(segundoDetalle.open).toBe(false);

    fixture.componentRef.setInput('referencia', [segunda]);
    fixture.detectChanges();

    const [restante] = panel.querySelectorAll('details');
    expect(restante.querySelector('code')?.textContent).toBe('x=3');
    expect(restante.open).toBe(false);
    expect(restante).toBe(segundoDetalle);
  });

  it('muestra cifra y máximo con el rótulo orientativo, incluso con un puntaje de cero', () => {
    const fixture = crearPanel();
    fixture.componentRef.setInput('puntajeEstimado', 0);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.textContent).toContain('Estimación orientativa (no oficial)');
    expect(panel.textContent).toContain('0 de 100 puntos');
    expect(panel.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
  });

  it('anuncia la falta de estimación por lectura dudosa al llegar a LISTO', () => {
    const fixture = crearPanel();
    const incidencia: readonly IncidenciaProceso[] = [
      { codigo: 'LECTURA_DUDOSA', mensaje: 'Revisa el manuscrito.', reintentable: false },
    ];
    fixture.componentRef.setInput('estado', 'GENERANDO_PDF');
    fixture.componentRef.setInput('incidencia', incidencia);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const estado = panel.querySelector('[role="status"]');
    expect(estado?.textContent?.trim()).toBe('');

    fixture.componentRef.setInput('estado', 'LISTO');
    fixture.detectChanges();
    expect(panel.querySelector('[role="status"]')).toBe(estado);
    expect(estado?.textContent).toContain('Estimación sin emitir por lectura dudosa.');
    expect(panel.textContent).not.toContain('de 100 puntos');
  });

  it('explica la ausencia de escala y conserva el aviso si también hay lectura dudosa', () => {
    const fixture = crearPanel();
    fixture.componentRef.setInput('puntajeMaximo', null);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.textContent).toContain('El examen no tiene una escala de puntuación configurada.');
    expect(panel.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(panel.textContent).not.toContain('0 de');

    fixture.componentRef.setInput('incidencia', [
      { codigo: 'LECTURA_DUDOSA', mensaje: 'Revisa el manuscrito.', reintentable: false },
    ] satisfies readonly IncidenciaProceso[]);
    fixture.detectChanges();
    expect(panel.textContent).toContain('El examen no tiene una escala de puntuación configurada.');
    expect(panel.querySelector('[role="status"]')?.textContent).toContain(
      'Estimación sin emitir por lectura dudosa.',
    );
  });
});
