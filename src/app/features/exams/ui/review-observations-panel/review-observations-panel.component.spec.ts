import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type {
  ReferenceExercise,
  ProcessingIssue,
  Phase1Observation,
} from '../../data-access/exams-contract.types';
import { ReviewObservationsPanelComponent } from './review-observations-panel.component';

function exercise(id: string, label: string, latex: string, number = 1): ReferenceExercise {
  return {
    ejercicioId: id,
    claveEjercicio: id,
    clavePadre: null,
    ejercicio: label,
    criterioResultado: null,
    pasos: [{ numero: number, latex }],
  };
}

function setComparedReference(
  fixture: ComponentFixture<ReviewObservationsPanelComponent>,
  exercises: ReferenceExercise[],
): void {
  fixture.componentRef.setInput('comparedReference', {
    referenciaVersion: '7dbc837b-cdc5-412e-84b7-a69174f236ab',
    cuadernilloVersion: 1,
    ejercicios: exercises,
  });
}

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
    const reference = [
      exercise('b', 'Ejercicio B', 'y=3'),
      exercise('1', 'Ejercicio 1', 'x=−1', 2),
    ];
    const pages: number[] = [];
    fixture.componentInstance.selectPage.subscribe((page) => pages.push(page));
    fixture.componentRef.setInput('observations', observations);
    setComparedReference(fixture, reference);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const categories = Array.from(panel.querySelectorAll('.state-badge'), (el) =>
      el.textContent?.trim(),
    );
    expect(categories).toEqual([
      'Error sustentado',
      'Duda de lectura',
    ]);
    const exercises = Array.from(panel.querySelectorAll('.exercise'));
    expect(exercises[0].textContent).not.toMatch(/\bpasos? \d/u);
    expect(exercises[0].textContent).toContain('El exponente no se distingue.');
    expect(exercises[0].querySelector('details math')?.textContent).toBe('x=−1');

    const action = exercises[0].querySelectorAll('button')[1];
    expect(action.getAttribute('aria-label')).toBe('Ver página 3 · Ejercicio 1');
    action.click();
    expect(pages).toEqual([3]);
    panel.querySelectorAll<HTMLButtonElement>('nav button')[1].click();
    fixture.detectChanges();
    expect(panel.querySelectorAll('.exercise')).toHaveLength(1);
    expect(panel.querySelector('.state-badge')?.textContent?.trim()).toBe('Procedimiento por revisar');
    expect(panel.querySelector('details math')?.textContent).toBe('y=3');
  });

  it('renders repeated findings once and deduplicates page buttons for each exercise', () => {
    const fixture = createPanel();
    const reading = 'No se distingue con certeza el desarrollo de este paso en la página indicada.';
    const method = 'Este paso requiere contrastar el método escrito con la solución de referencia.';
    const closing = 'En la rama x=-3, revisa el cierre numérico.';
    const row = (
      ejercicio: string,
      pagina: number,
      paso: number,
      categoria: Phase1Observation['categoria'],
      detalle: string,
    ): Phase1Observation => ({ ejercicio, pagina, paso, categoria, detalle });
    fixture.componentRef.setInput('contextInHeader', true);
    fixture.componentRef.setInput('observations', [
      row('Sin identificar', 2, 2, 'DUDA_DE_LECTURA', reading),
      row('a', 2, 1, 'DUDA_DE_LECTURA', reading),
      row('a', 2, 1, 'DUDA_DE_LECTURA', reading),
      row('5', 3, 29, 'DUDA_DE_LECTURA', reading),
      row('5', 3, 1, 'PROCEDIMIENTO_POR_REVISAR', method),
      row('5', 3, 2, 'PROCEDIMIENTO_POR_REVISAR', method),
      row('5', 3, 3, 'PROCEDIMIENTO_POR_REVISAR', closing),
      row('5', 2, 4, 'PROCEDIMIENTO_POR_REVISAR', method),
      row('4', 2, 1, 'PROCEDIMIENTO_POR_REVISAR', method),
      row('1', 1, 1, 'PROCEDIMIENTO_POR_REVISAR', method),
      row('2', 1, 1, 'PROCEDIMIENTO_POR_REVISAR', method),
    ]);
    const pages: number[] = [];
    fixture.componentInstance.selectPage.subscribe((page) => pages.push(page));
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const buttons = panel.querySelectorAll<HTMLButtonElement>('nav button');
    buttons[4].click();
    fixture.detectChanges();
    const unidentified = panel.querySelector('.exercise')!;
    expect(
      [...buttons].map((heading) => heading.textContent.trim()),
    ).toEqual(['Ejercicio 1', 'Ejercicio 2', 'Ejercicio 4', 'Ejercicio 5', 'Sin identificar']);
    expect(unidentified.querySelectorAll('app-math-expression')).toHaveLength(1);
    expect(panel.querySelector('details[open]')).toBeNull();
    expect(unidentified.querySelectorAll('.exercise__pages button')).toHaveLength(1);
    buttons[3].click();
    fixture.detectChanges();
    const fifth = panel.querySelector('.exercise')!;
    expect(
      [...fifth.querySelectorAll('app-math-expression')].map((message) =>
        message.textContent.trim(),
      ),
    ).toEqual([
      'El desarrollo no se distingue con claridad.',
      'Conviene contrastar el método escrito con el solucionario.',
      closing,
    ]);
    expect(fifth.querySelectorAll('.state-badge')).toHaveLength(2);
    const originals = [...fifth.querySelectorAll<HTMLButtonElement>('.exercise__pages button')];
    expect(originals.map((button) => button.textContent.trim())).toEqual([
      'Ver página 2',
      'Ver página 3',
    ]);
    originals[1].click();
    expect(pages).toEqual([3]);
    expect(document.activeElement).toBe(originals[1]);
  });

  it('groups subpart aliases and withholds an ambiguous reference without hiding the parent', () => {
    const fixture = createPanel();
    const main = exercise('main-3', '3', 'x=30');
    const dotted = exercise('dotted-3a', 'Ejercicio 3.a', 'x=31');
    const subpart = exercise('subpart-3a', '3a', 'x=32');
    fixture.componentRef.setInput(
      'observations',
      ['3', 'Ejercicio 3.a', '3a', '3 (a)'].map((ejercicio, index): Phase1Observation => ({
        ejercicio,
        pagina: 3,
        paso: index + 1,
        categoria: 'PROCEDIMIENTO_POR_REVISAR',
        detalle: 'Revisar el resultado.',
      })),
    );
    setComparedReference(fixture, [main, subpart]);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const formulas = () => Array.from(panel.querySelectorAll<HTMLButtonElement>('nav button'), button => {
      button.click();
      fixture.detectChanges();
      return panel.querySelector('.exercise details math')?.textContent;
    });
    expect(formulas()).toEqual(['x=30', 'x=32']);

    setComparedReference(fixture, [main, dotted, subpart]);
    fixture.detectChanges();
    expect(formulas()).toEqual(['x=30', undefined]);
    expect(panel.querySelector('.exercise')?.textContent).toContain('Hay más de un ejercicio de referencia');
    expect(panel.textContent).not.toContain('x=31');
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
    setComparedReference(fixture, [
      exercise('5', 'Ejercicio 5: Continuidad de función a trozos en todo R', 'f(3)=−31', 3),
      exercise('5a', 'Inciso 5a. Límites laterales', 'x=2'),
    ]);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const [solution] = panel.querySelectorAll('details');
    expect(panel.querySelectorAll('details')).toHaveLength(1);
    expect(panel.querySelector('.exercise h3')?.textContent?.trim()).toBe('Ejercicio 5');
    expect(solution.querySelector('summary')?.textContent?.trim()).toBe(
      'Solucionario del enunciado · Ejercicio 5: Continuidad de función a trozos en todo R',
    );
    solution.querySelector('summary')!.click();
    expect(solution.open).toBe(true);
    expect(solution.querySelector('math')?.textContent).toBe('f(3)=−31');
  });

  it('shows one reference per exercise and numeric subpart', () => {
    const fixture = createPanel();
    const cases = [
      { exercise: '5', label: '5. Continuidad', latex: 'f(3)=10' },
      { exercise: '5.1', label: 'Ejercicio 5.1: Rama izquierda', latex: 'f(3)=30' },
      { exercise: '5.2', label: 'Problema 5.2. Rama derecha', latex: 'f(3)=40' },
      { exercise: '5a', label: 'Inciso 5a. Límites laterales', latex: 'f(3)=20' },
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
    setComparedReference(
      fixture,
      cases.map(({ exercise: key, label, latex }) => exercise(key, label, latex)),
    );
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const groups = Array.from(panel.querySelectorAll<HTMLButtonElement>('nav button'), (button) => {
      button.click();
      fixture.detectChanges();
      const group = panel.querySelector('.exercise')!;
      return {
      exercise: group.querySelector('h3')?.textContent?.trim(),
      solutions: Array.from(group.querySelectorAll('details'), (solution) => ({
        label: solution.querySelector('summary')?.textContent?.trim(),
        latex: solution.querySelector('math')?.textContent?.trim(),
      })),
    }; });
    expect(groups).toEqual(
      cases.map(({ exercise, label, latex }) => ({
        exercise: `Ejercicio ${exercise}`,
        solutions: [{ label: `Solucionario del enunciado · ${label}`, latex }],
      })),
    );
  });

  it('resets an open disclosure when the reference identity changes', () => {
    const fixture = createPanel();
    const first = exercise('1', 'Ejercicio 1', 'x=−1');
    const second = exercise('1-replacement', 'Ejercicio 1', 'x=3');
    fixture.componentRef.setInput('observations', [
      {
        ejercicio: '1',
        pagina: 2,
        paso: 1,
        categoria: 'ERROR_SUSTENTADO',
        detalle: 'Revisar el signo.',
      },
    ] satisfies Phase1Observation[]);
    setComparedReference(fixture, [first]);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const firstDetail = panel.querySelector('details')!;
    firstDetail.querySelector('summary')!.click();
    expect(firstDetail.open).toBe(true);

    setComparedReference(fixture, [second]);
    fixture.detectChanges();

    const remaining = panel.querySelector('details')!;
    expect(remaining.querySelector('math')?.textContent).toBe('x=3');
    expect(remaining.open).toBe(false);
    expect(remaining).not.toBe(firstDetail);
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
    expect(panel.textContent).toContain('El enunciado no tiene una escala de puntuación configurada.');
    expect(panel.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
    expect(panel.textContent).not.toContain('0 de');

    fixture.componentRef.setInput('issue', [
      { codigo: 'LECTURA_DUDOSA', mensaje: 'Revisa el manuscrito.', reintentable: false },
    ] satisfies readonly ProcessingIssue[]);
    fixture.detectChanges();
    expect(panel.textContent).toContain('El enunciado no tiene una escala de puntuación configurada.');
    expect(panel.querySelector('[role="status"]')?.textContent).toContain(
      'Estimación sin emitir por lectura dudosa.',
    );
  });
});
