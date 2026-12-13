import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { vi } from 'vitest';
import type { Phase1ExamDetail, ResultCriterion } from '../../data-access/exams-contract.types';
import {
  REFERENCE_CONFIRMATION,
  type ReferenceConfirmation,
} from '../../data-access/reference-iteration.ports';
import { ReferencePanelComponent } from './reference-panel.component';

const BASE_VERSION = 'a48cae1d-11e1-4030-867d-aae3489ea601';
const NEXT_VERSION = 'a48cae1d-11e1-4030-867d-aae3489ea602';
const SCOPE = { sectionId: 'test-section', examId: 'test-exam' };
const EXAM: Phase1ExamDetail = {
  id: SCOPE.examId,
  elementoId: 'test-element',
  titulo: 'Examen regular',
  puntajeMaximo: null,
  estadoReferencia: 'LISTA',
  actualizadoEn: '2026-12-10T12:00:00Z',
  referenciaVersion: BASE_VERSION,
  referencia: [
    {
      ejercicioId: 'exercise-3a',
      criterioResultado: null,
      claveEjercicio: '3a',
      clavePadre: '3',
      ejercicio: 'Ejercicio 3a',
      pasos: [
        { numero: 1, latex: 'Calculamos $\\frac{1}{2}$ y $\\sqrt{x}$.' },
        { numero: 2, latex: 'x=1' },
      ],
    },
    {
      ejercicioId: 'exercise-3b',
      criterioResultado: null,
      claveEjercicio: '3b',
      clavePadre: '3',
      ejercicio: 'Ejercicio 3b',
      pasos: [{ numero: 1, latex: '\\lim_{x\\to 2}x' }],
    },
    {
      ejercicioId: 'exercise-5',
      criterioResultado: null,
      claveEjercicio: '5',
      clavePadre: null,
      ejercicio: '5',
      pasos: [{ numero: 1, latex: 'x=1' }],
    },
    {
      ejercicioId: 'exercise-5a',
      criterioResultado: null,
      claveEjercicio: '5a',
      clavePadre: '5',
      ejercicio: '5a',
      pasos: [{ numero: 1, latex: 'x=2' }],
    },
    {
      ejercicioId: 'exercise-5-1',
      criterioResultado: null,
      claveEjercicio: '5.1',
      clavePadre: '5',
      ejercicio: '5.1',
      pasos: [{ numero: 1, latex: 'x=3' }],
    },
    {
      ejercicioId: 'exercise-5-2',
      criterioResultado: null,
      claveEjercicio: '5.2',
      clavePadre: '5',
      ejercicio: '5.2',
      pasos: [{ numero: 1, latex: 'x=4' }],
    },
  ],
  incidencia: [],
};

describe('ReferencePanelComponent', () => {
  function mount(exam = EXAM) {
    let response = new Subject<ReferenceConfirmation>();
    const confirm = vi.fn(() => response);
    TestBed.configureTestingModule({
      imports: [ReferencePanelComponent],
      providers: [
        provideHttpClient(),
        provideRouter([]),
        { provide: REFERENCE_CONFIRMATION, useValue: { confirm } },
      ],
    });
    const fixture = TestBed.createComponent(ReferencePanelComponent);
    fixture.componentRef.setInput('exam', exam);
    fixture.componentRef.setInput('scope', SCOPE);
    fixture.componentInstance.currentExam.subscribe((exam) => {
      fixture.componentRef.setInput('exam', exam);
    });
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    function click(text: string, selector = 'button') {
      const target = [...element.querySelectorAll<HTMLElement>(selector)].find(
        (item) => item.textContent?.trim() === text,
      );
      if (!target) throw new Error('Missing control: ' + text);
      target.click();
      fixture.detectChanges();
    }
    function replaceText(value: string) {
      const text = element.querySelector<HTMLInputElement>('app-equation-editor input')!;
      text.value = value;
      text.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }
    return {
      fixture,
      element,
      click,
      replaceText,
      confirm,
      response: () => response,
      resetResponse: () => {
        response = new Subject();
      },
    };
  }

  it('renders fractions, roots and limits and keeps distinct subpart anchors in order', () => {
    const { element, click } = mount();
    const buttons = [...element.querySelectorAll('nav button')];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'Ejercicio 3',
      'Ejercicio 3a',
      'Ejercicio 3b',
      'Ejercicio 5',
      '5a',
      '5.1',
      '5.2',
    ]);
    const targets = buttons.map((button) => button.getAttribute('aria-controls'));
    expect(new Set(targets).size).toBe(buttons.length);
    expect(targets.every((id) => id && element.querySelector(`[id="${id}"]`))).toBe(true);
    click('Ejercicio 3b', 'nav button');
    expect(element.querySelectorAll('nav [aria-current="location"]')).toHaveLength(1);
    expect(element.querySelector('nav [aria-current="location"]')).toBe(buttons[2]);
    expect(element.querySelector('mfrac')).not.toBeNull();
    expect(element.querySelector('msqrt')).not.toBeNull();
    expect(element.querySelector('munder')).not.toBeNull();
    expect(element.textContent).toContain('Calculamos');
    expect(element.textContent).not.toContain('\\frac');
  });

  it('keeps an edited draft after a failure and publishes only the version returned by the port', () => {
    const { element, click, replaceText, confirm, response, resetResponse, fixture } = mount();
    click('Modificar', '[aria-label="Modificar Ejercicio 3a"]');
    replaceText('Resultado: ');
    click('Ejercicio 3b', 'nav button');
    click('Confirmar');
    expect(confirm).toHaveBeenCalledExactlyOnceWith(SCOPE, {
      baseVersion: BASE_VERSION,
      exerciseId: 'exercise-3a',
      idempotencyKey: expect.any(String),
      steps: [
        { numero: 1, latex: '\\text{Resultado: }\\frac{1}{2}\\text{ y }\\sqrt{x}\\text{.}' },
        { numero: 2, latex: 'x=1' },
      ],
    });
    click('Confirmando…');
    expect(confirm).toHaveBeenCalledTimes(1);
    response().error(new Error('Untrusted technical message'));
    fixture.detectChanges();
    expect(element.textContent).toContain('Conservamos tu borrador');
    expect(element.textContent).not.toContain('Untrusted technical message');
    resetResponse();
    click('Confirmar');
    expect(confirm.mock.calls[1]).toEqual(confirm.mock.calls[0]);
    const revised = structuredClone(EXAM);
    revised.referenciaVersion = NEXT_VERSION;
    revised.referencia[0].pasos[0].latex = 'Resultado $\\frac{1}{2}$';
    response().next({ type: 'confirmed', exam: revised });
    response().complete();
    fixture.detectChanges();
    expect(element.querySelector('[data-testid="reference-version"]')?.textContent).toBe(
      NEXT_VERSION,
    );
    expect(element.querySelector('app-equation-editor')).toBeNull();
    expect(element.textContent).toContain('Ejercicio 3b');
  });

  it('keeps the draft beside the newer reference on conflict and discards it only on cancel', () => {
    const { element, click, replaceText, confirm, fixture, response } = mount();
    click('Modificar', '[aria-label="Modificar Ejercicio 3a"]');
    replaceText('Mi borrador');
    click('Confirmar');
    response().next({ type: 'conflict', exam: { ...EXAM, referenciaVersion: NEXT_VERSION } });
    response().complete();
    fixture.detectChanges();
    expect(element.textContent).toContain('versión más reciente');
    expect(element.querySelector<HTMLInputElement>('app-equation-editor input')?.value).toBe(
      'Mi borrador',
    );
    click('Confirmar');
    expect(confirm).toHaveBeenCalledTimes(1);
    click('Cancelar');
    expect(element.querySelector('app-equation-editor')).toBeNull();
    expect(element.textContent).toContain(NEXT_VERSION);
  });

  it('reapplies only edited steps on the new version', () => {
    const { click, replaceText, confirm, fixture } = mount();
    click('Modificar', '[aria-label="Modificar Ejercicio 3a"]');
    replaceText('Paso editado');
    const latest = structuredClone(EXAM);
    latest.referenciaVersion = NEXT_VERSION;
    latest.referencia[0].pasos[1].latex = 'x=2';
    fixture.componentRef.setInput('exam', latest);
    fixture.detectChanges();
    click('Aplicar borrador a la versión vigente');
    click('Confirmar');
    expect(confirm).toHaveBeenCalledExactlyOnceWith(SCOPE, {
      baseVersion: NEXT_VERSION,
      exerciseId: 'exercise-3a',
      idempotencyKey: expect.any(String),
      steps: [
        { numero: 1, latex: '\\text{Paso editado}\\frac{1}{2}\\text{ y }\\sqrt{x}\\text{.}' },
        { numero: 2, latex: 'x=2' },
      ],
    });
  });

  it('requires an explicit choice before confirming a step changed by both sessions', () => {
    const { element, click, replaceText, confirm, fixture } = mount();
    click('Modificar', '[aria-label="Modificar Ejercicio 3a"]');
    replaceText('Mi cambio');
    const latest = structuredClone(EXAM);
    latest.referenciaVersion = NEXT_VERSION;
    latest.referencia[0].pasos[0].latex = 'Cambio de otra sesión';
    fixture.componentRef.setInput('exam', latest);
    fixture.detectChanges();
    click('Aplicar borrador a la versión vigente');
    expect(element.textContent).toContain('cambió en ambas sesiones');
    click('Confirmar');
    expect(confirm).not.toHaveBeenCalled();
    click('Conservar vigente');
    click('Confirmar');
    expect(confirm).toHaveBeenCalledWith(
      SCOPE,
      expect.objectContaining({
        baseVersion: NEXT_VERSION,
        steps: latest.referencia[0].pasos,
      }),
    );
  });

  it('focuses a single input and edits fractions with the keyboard', () => {
    const { element, click, replaceText, confirm, fixture } = mount();
    click('Modificar', '[aria-label="Modificar Ejercicio 3a"]');
    const inputs = element.querySelectorAll<HTMLInputElement>('app-equation-editor input');
    expect(inputs).toHaveLength(1);
    expect(document.activeElement).toBe(inputs[0]);
    for (const expected of ['1', '2']) {
      inputs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true }));
      fixture.detectChanges();
      expect(inputs[0].value).toBe(expected);
    }
    replaceText('3');
    click('Confirmar');
    expect(confirm).toHaveBeenCalledWith(
      SCOPE,
      expect.objectContaining({
        steps: [
          expect.objectContaining({ latex: expect.stringContaining('\\frac{1}{3}') }),
          EXAM.referencia[0].pasos[1],
        ],
      }),
    );
  });

  it('requires a choice before publishing a criterion changed by both sessions', () => {
    const { element, click, confirm, fixture } = mount();
    click('Modificar', '[aria-label="Modificar Ejercicio 3a"]');
    const target = element.querySelector<HTMLSelectElement>('.criterion-fields select')!;
    target.value = 'VALOR';
    target.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const [expected, maximum] =
      element.querySelectorAll<HTMLInputElement>('.criterion-fields input');
    expected.value = '3/4';
    expected.dispatchEvent(new Event('input'));
    maximum.value = '2,5';
    maximum.dispatchEvent(new Event('input'));
    const latest = structuredClone(EXAM);
    latest.referenciaVersion = NEXT_VERSION;
    latest.referencia[0].criterioResultado = {
      objetivo: { tipo: 'VALOR' },
      resultadoEsperado: '1',
      puntajeMaximo: 2,
    };
    fixture.componentRef.setInput('exam', latest);
    fixture.detectChanges();
    click('Aplicar borrador a la versión vigente');
    click('Confirmar');
    expect(confirm).not.toHaveBeenCalled();
    click('Conservar mi criterio');
    click('Confirmar');
    expect(confirm).toHaveBeenCalledWith(
      SCOPE,
      expect.objectContaining({
        baseVersion: NEXT_VERSION,
        resultCriterion: {
          objetivo: { tipo: 'VALOR' },
          resultadoEsperado: '3/4',
          puntajeMaximo: 2.5,
        },
      }),
    );
  });

  it('edits the steps of a grouping exercise without displaying or sending a criterion', () => {
    const { element, click, replaceText, confirm } = mount();
    click('Modificar', '[aria-label="Modificar 5"]');
    expect(element.querySelector('.criterion-fields')).toBeNull();
    replaceText('Paso del agrupador');
    click('Confirmar');
    expect(confirm).toHaveBeenCalledExactlyOnceWith(SCOPE, {
      baseVersion: BASE_VERSION,
      exerciseId: 'exercise-5',
      idempotencyKey: expect.any(String),
      steps: [{ numero: 1, latex: expect.stringContaining('Paso del agrupador') }],
    });
  });

  it('loads a function criterion and sends only the fields of a variable criterion', () => {
    const exam = structuredClone(EXAM);
    exam.referencia[0].criterioResultado = {
      objetivo: { tipo: 'FUNCION', nombre: 'f', argumento: '3' },
      resultadoEsperado: '1/2',
      puntajeMaximo: 2,
    };
    const { element, click, confirm, fixture } = mount(exam);
    click('Modificar', '[aria-label="Modificar Ejercicio 3a"]');
    const target = element.querySelector<HTMLSelectElement>('.criterion-fields select')!;
    expect(target.value).toBe('FUNCION');
    expect(
      [...element.querySelectorAll<HTMLInputElement>('.criterion-fields input')].map(
        (input) => input.value,
      ),
    ).toEqual(['f', '3', '1/2', '2']);
    target.value = 'VARIABLE';
    target.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    click('Confirmar');
    expect(confirm).toHaveBeenCalledWith(
      SCOPE,
      expect.objectContaining({
        resultCriterion: {
          objetivo: { tipo: 'VARIABLE', nombre: 'f' },
          resultadoEsperado: '1/2',
          puntajeMaximo: 2,
        },
      }),
    );
  });

  it.each<{
    objective: ResultCriterion['objetivo'];
    fields: string[];
    expected: string;
  }>([
    { objective: { tipo: 'EXPONENCIAL' }, fields: [], expected: 'exp(2/3)' },
    {
      objective: { tipo: 'FUNCION_DOMINIO', expresion: 'f(g(x))', variable: 'x' },
      fields: ['f(g(x))', 'x'],
      expected: '1/(x+2); R-{-2}',
    },
    {
      objective: { tipo: 'ASIGNACIONES', nombres: ['a', 'b'] },
      fields: ['a, b'],
      expected: 'a=-5; b=-16',
    },
    {
      objective: { tipo: 'DEMOSTRACION', valorEnunciado: '-2' },
      fields: ['-2'],
      expected: 'Elige un delta y comprueba la condición.',
    },
  ])(
    'loads and confirms the $objective.tipo criterion using the published shape',
    ({ objective, fields, expected }) => {
      const exam = structuredClone(EXAM);
      exam.referencia[0].criterioResultado = {
        objetivo: objective,
        resultadoEsperado: expected,
        puntajeMaximo: 2,
      };
      const { element, click, confirm, fixture } = mount(exam);
      click('Modificar', '[aria-label="Modificar Ejercicio 3a"]');
      expect(element.querySelector<HTMLSelectElement>('.criterion-fields select')?.value).toBe(
        objective.tipo,
      );
      const inputs = [...element.querySelectorAll<HTMLInputElement>('.criterion-fields input')];
      expect(inputs.map((input) => input.value)).toEqual([...fields, expected, '2']);
      const maximum = inputs.at(-1)!;
      maximum.value = '1,9';
      maximum.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      click('Confirmar');
      expect(confirm).toHaveBeenCalledWith(
        SCOPE,
        expect.objectContaining({
          resultCriterion: { objetivo: objective, resultadoEsperado: expected, puntajeMaximo: 1.9 },
        }),
      );
    },
  );

  it.each<[string, number | null | undefined]>([
    ['1,5', 1.5],
    ['1.5', 1.5],
    ['', null],
    ['1000', 1000],
    ['0x10', undefined],
    ['1e2', undefined],
    ['0', undefined],
    ['-1', undefined],
    ['1000.01', undefined],
  ])('validates a maximum entered as %j before sending the criterion', (text, points) => {
    const { element, click, confirm, fixture } = mount();
    click('Modificar', '[aria-label="Modificar Ejercicio 3a"]');
    const target = element.querySelector<HTMLSelectElement>('.criterion-fields select')!;
    target.value = 'VALOR';
    target.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const [expected, maximum] =
      element.querySelectorAll<HTMLInputElement>('.criterion-fields input');
    expected.value = '3/4';
    expected.dispatchEvent(new Event('input'));
    maximum.value = text;
    maximum.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    click('Confirmar');
    if (points === undefined) {
      expect(confirm).not.toHaveBeenCalled();
      expect(maximum.getAttribute('aria-invalid')).toBe('true');
      expect(maximum.closest('label')?.nextElementSibling?.id).toBe(
        maximum.getAttribute('aria-describedby'),
      );
    } else {
      expect(maximum.getAttribute('aria-invalid')).toBeNull();
      expect(confirm).toHaveBeenCalledWith(
        SCOPE,
        expect.objectContaining({
          resultCriterion: {
            objetivo: { tipo: 'VALOR' },
            resultadoEsperado: '3/4',
            puntajeMaximo: points,
          },
        }),
      );
    }
  });
});
