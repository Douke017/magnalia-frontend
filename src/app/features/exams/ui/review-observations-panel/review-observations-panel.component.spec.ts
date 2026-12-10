import { TestBed } from '@angular/core/testing';
import type {
  ReferenceExercise,
  ProcessingIssue,
  Phase1Observation,
} from '../../data-access/exams-contract.types';
import { ReviewObservationsPanelComponent } from './review-observations-panel.component';

describe('ReviewObservationsPanelComponent', () => {
  function createPanel() {
    const fixture = TestBed.createComponent(ReviewObservationsPanelComponent);
    fixture.componentRef.setInput('state', 'LISTO');
    fixture.componentRef.setInput('observations', []);
    fixture.componentRef.setInput('estimatedScore', null);
    fixture.componentRef.setInput('maximumScore', 100);
    return fixture;
  }

  it('distinguishes categories and matches each exercise to its own reference', () => {
    const fixture = createPanel();
    const observations: readonly Phase1Observation[] = [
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
    const reference: readonly ReferenceExercise[] = [
      { ejercicio: 'Ejercicio B', pasos: [{ numero: 1, latex: 'y=3' }] },
      { ejercicio: 'Ejercicio 1', pasos: [{ numero: 2, latex: 'x=-1' }] },
    ];
    const pages: number[] = [];
    fixture.componentInstance.selectPage.subscribe((page) => pages.push(page));
    fixture.componentRef.setInput('observations', observations);
    fixture.componentRef.setInput('reference', reference);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const categories = Array.from(panel.querySelectorAll('.state-badge'), (el) =>
      el.textContent?.trim(),
    );
    expect(categories).toEqual([
      'Error sustentado',
      'Duda de lectura',
      'Procedimiento por revisar',
    ]);
    const exercises = Array.from(panel.querySelectorAll('.exercise'));
    expect(exercises[0].textContent).toContain('Página 3 · Paso 4');
    expect(exercises[0].textContent).toContain('El exponente no se distingue.');
    expect(exercises[0].querySelector('details code')?.textContent).toBe('x=-1');
    expect(exercises[1].querySelector('details code')?.textContent).toBe('y=3');
    const action = exercises[0].querySelectorAll('button')[1];
    expect(action.getAttribute('aria-label')).toBe(
      'Ver página 3, paso 4, 1 (Duda de lectura)',
    );
    action.click();
    expect(pages).toEqual([3]);
  });

  it('shows each equivalent reference with its label and step numbers', () => {
    const fixture = createPanel();
    const reference: readonly ReferenceExercise[] = [
      { ejercicio: 'Ejercicio 1', pasos: [{ numero: 1, latex: 'x=2' }] },
      { ejercicio: 'Problema 1', pasos: [{ numero: 1, latex: 'x=3' }] },
      { ejercicio: 'Ejercicio 2', pasos: [{ numero: 1, latex: 'y=2' }] },
    ];
    fixture.componentRef.setInput('observations', [
      {
        ejercicio: '1',
        pagina: 2,
        paso: 1,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'Se perdió el signo menos al dividir.',
      },
    ] satisfies Phase1Observation[]);
    fixture.componentRef.setInput('reference', reference);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.querySelector('.exercise h3')?.textContent?.trim()).toBe('1');
    expect(panel.querySelector('.missing-reference')).toBeNull();

    const readSolutions = () =>
      Array.from(panel.querySelectorAll('details'), (solution) => {
        if (!solution.open) solution.querySelector('summary')?.click();
        expect(solution.open).toBe(true);
        return {
          title: solution.querySelector('summary')?.textContent?.trim(),
          steps: Array.from(solution.querySelectorAll('li'), (step) => [
            step.querySelector('strong')?.textContent?.trim(),
            step.querySelector('code')?.textContent?.trim(),
          ]),
        };
      });
    const expected = [
      { title: 'Solución de referencia · Ejercicio 1', steps: [['Paso 1', 'x=2']] },
      { title: 'Solución de referencia · Problema 1', steps: [['Paso 1', 'x=3']] },
    ];
    expect(readSolutions()).toEqual(expected);

    fixture.componentRef.setInput('reference', [
      ...reference,
      { ejercicio: '1', pasos: [{ numero: 3, latex: 'x=-1' }] },
    ]);
    fixture.detectChanges();

    expect(readSolutions()).toEqual([
      ...expected,
      { title: 'Solución de referencia · 1', steps: [['Paso 3', 'x=-1']] },
    ]);
  });

  it('opens the reference under a descriptive title and preserves subpart identity', () => {
    const fixture = createPanel();
    fixture.componentRef.setInput('observations', [
      {
        ejercicio: '5',
        pagina: 3,
        paso: 31,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'La evaluación de referencia da f(3) = -31.',
      },
    ] satisfies Phase1Observation[]);
    fixture.componentRef.setInput('reference', [
      {
        ejercicio: 'Ejercicio 5: Continuidad de función a trozos en todo R',
        pasos: [{ numero: 3, latex: 'f(3)=-31' }],
      },
      { ejercicio: 'Inciso 5a. Límites laterales', pasos: [{ numero: 1, latex: 'x=2' }] },
    ] satisfies ReferenceExercise[]);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const [solution] = panel.querySelectorAll('details');
    expect(panel.querySelectorAll('details')).toHaveLength(1);
    expect(panel.querySelector('.exercise h3')?.textContent?.trim()).toBe('5');
    expect(solution.querySelector('summary')?.textContent?.trim()).toBe(
      'Solución de referencia · Ejercicio 5: Continuidad de función a trozos en todo R',
    );
    solution.querySelector('summary')!.click();
    expect(solution.open).toBe(true);
    expect(solution.querySelector('code')?.textContent).toBe('f(3)=-31');
  });

  it('shows one reference per exercise and numeric subpart', () => {
    const fixture = createPanel();
    const cases = [
      { exercise: '5', label: '5. Continuidad', latex: 'f(3)=10' },
      { exercise: '5a', label: 'Inciso 5a. Límites laterales', latex: 'f(3)=20' },
      { exercise: '5.1', label: 'Ejercicio 5.1: Rama izquierda', latex: 'f(3)=30' },
      { exercise: '5.2', label: 'Problema 5.2. Rama derecha', latex: 'f(3)=40' },
    ];
    fixture.componentRef.setInput(
      'observations',
      cases.map(({ exercise }, index): Phase1Observation => ({
        ejercicio: exercise,
        pagina: 3,
        paso: index + 1,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'Revisar el resultado.',
      })),
    );
    fixture.componentRef.setInput(
      'reference',
      cases.map(({ label, latex }): ReferenceExercise => ({
        ejercicio: label,
        pasos: [{ numero: 1, latex }],
      })),
    );
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const groups = Array.from(panel.querySelectorAll('.exercise'), (group) => ({
      exercise: group.querySelector('h3')?.textContent?.trim(),
      solutions: Array.from(group.querySelectorAll('details'), (solution) => ({
        label: solution.querySelector('summary')?.textContent?.trim(),
        latex: solution.querySelector('code')?.textContent?.trim(),
      })),
    }));
    expect(groups).toEqual(
      cases.map(({ exercise, label, latex }) => ({
        exercise,
        solutions: [{ label: `Solución de referencia · ${label}`, latex }],
      })),
    );
  });

  it('keeps the second disclosure closed when a reference with the same label is removed', () => {
    const fixture = createPanel();
    const first: ReferenceExercise = {
      ejercicio: 'Ejercicio 1',
      pasos: [{ numero: 1, latex: 'x=-1' }],
    };
    const second: ReferenceExercise = {
      ejercicio: 'Ejercicio 1',
      pasos: [{ numero: 1, latex: 'x=3' }],
    };
    fixture.componentRef.setInput('observations', [
      {
        ejercicio: '1',
        pagina: 2,
        paso: 1,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'Revisar el signo.',
      },
    ] satisfies Phase1Observation[]);
    fixture.componentRef.setInput('reference', [first, second]);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const [firstDetail, secondDetail] = panel.querySelectorAll('details');
    firstDetail.querySelector('summary')!.click();
    expect(firstDetail.open).toBe(true);
    expect(secondDetail.open).toBe(false);

    fixture.componentRef.setInput('reference', [second]);
    fixture.detectChanges();

    const [remaining] = panel.querySelectorAll('details');
    expect(remaining.querySelector('code')?.textContent).toBe('x=3');
    expect(remaining.open).toBe(false);
    expect(remaining).toBe(secondDetail);
  });

  it('shows the score and maximum under the advisory label, including a zero score', () => {
    const fixture = createPanel();
    fixture.componentRef.setInput('estimatedScore', 0);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.textContent).toContain('Estimación orientativa (no oficial)');
    expect(panel.textContent).toContain('0 de 100 puntos');
    expect(panel.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
  });

  it('announces that uncertain reading prevented a score estimate when processing reaches LISTO', () => {
    const fixture = createPanel();
    const issue: readonly ProcessingIssue[] = [
      { codigo: 'LECTURA_DUDOSA', mensaje: 'Revisa el manuscrito.', reintentable: false },
    ];
    fixture.componentRef.setInput('state', 'GENERANDO_PDF');
    fixture.componentRef.setInput('issue', issue);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const state = panel.querySelector('[role="status"]');
    expect(state?.textContent?.trim()).toBe('');

    fixture.componentRef.setInput('state', 'LISTO');
    fixture.detectChanges();
    expect(panel.querySelector('[role="status"]')).toBe(state);
    expect(state?.textContent).toContain('Estimación sin emitir por lectura dudosa.');
    expect(panel.textContent).not.toContain('de 100 puntos');
  });

  it('explains the missing scale and keeps the warning when reading is uncertain', () => {
    const fixture = createPanel();
    fixture.componentRef.setInput('maximumScore', null);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.textContent).toContain('El examen no tiene una escala de puntuación configurada.');
    expect(panel.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(panel.textContent).not.toContain('0 de');

    fixture.componentRef.setInput('issue', [
      { codigo: 'LECTURA_DUDOSA', mensaje: 'Revisa el manuscrito.', reintentable: false },
    ] satisfies readonly ProcessingIssue[]);
    fixture.detectChanges();
    expect(panel.textContent).toContain('El examen no tiene una escala de puntuación configurada.');
    expect(panel.querySelector('[role="status"]')?.textContent).toContain(
      'Estimación sin emitir por lectura dudosa.',
    );
  });
});
