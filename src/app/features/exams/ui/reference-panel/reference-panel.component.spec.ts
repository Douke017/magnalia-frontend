import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ExamsApiService } from '../../data-access/exams-api.service';
import { of, Subject } from 'rxjs';
import { vi } from 'vitest';
import type { Phase1ExamDetail } from '../../data-access/exams-contract.types';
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
      ejercicioId: 'exercise-1',
      enunciado: 'Calcular la composición de las funciones.',
      criterioResultado: {
        resultadoEsperado: '(f \\circ g)(x) = \\frac{2x^2+6x+5}{x^2+3x+2}',
        puntajeMaximo: null,
      },
      claveEjercicio: '1',
      clavePadre: null,
      ejercicio: '1',
      pasos: [
        { numero: 1, latex: 'Calculamos $\\frac{1}{2}$ y $\\sqrt{x}$.' },
        { numero: 2, latex: 'x=1' },
      ],
    },
    {
      ejercicioId: 'exercise-3a',
      criterioResultado: { resultadoEsperado: 'x = 2', puntajeMaximo: null },
      claveEjercicio: '3a',
      clavePadre: '3',
      ejercicio: '3a',
      pasos: [{ numero: 1, latex: '\\lim_{x\\to 2}x' }],
    },
    {
      ejercicioId: 'exercise-3b',
      criterioResultado: null,
      claveEjercicio: '3b',
      clavePadre: '3',
      ejercicio: 'Ejercicio 3b',
      pasos: [{ numero: 1, latex: 'x=2' }],
    },
    {
      ejercicioId: 'exercise-5',
      criterioResultado: null,
      claveEjercicio: '5',
      clavePadre: null,
      ejercicio: '5',
      pasos: [{ numero: 1, latex: 'Enunciado general' }],
    },
    {
      ejercicioId: 'exercise-5a',
      criterioResultado: null,
      claveEjercicio: '5a',
      clavePadre: '5',
      ejercicio: '5a',
      pasos: [{ numero: 1, latex: 'x=3' }],
    },
  ],
  incidencia: [],
};

describe('ReferencePanelComponent', () => {
  const impact = {
    semestreVigente: { periodo: '1-2026' }, materia: { nombre: 'Cálculo I' },
    afectados: [{ examenId: SCOPE.examId, paraleloId: SCOPE.sectionId, estadoCiclo: 'ABIERTO', designacion: 'A', titulo: EXAM.titulo }],
    excluidosCerrados: [],
  };

  function mount(exam = EXAM, previewWeightImpact = vi.fn(() => of(impact))) {
    let response = new Subject<ReferenceConfirmation>();
    const confirm = vi.fn(() => response);
    TestBed.configureTestingModule({
      imports: [ReferencePanelComponent],
      providers: [
        provideHttpClient(),
        provideRouter([]),
        { provide: ExamsApiService, useValue: { previewWeightImpact } },
        { provide: REFERENCE_CONFIRMATION, useValue: { confirm } },
      ],
    });
    const fixture = TestBed.createComponent(ReferencePanelComponent);
    fixture.componentRef.setInput('exam', exam);
    fixture.componentRef.setInput('scope', SCOPE);
    fixture.componentInstance.currentExam.subscribe((updated) => {
      fixture.componentRef.setInput('exam', updated);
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
    return {
      fixture,
      element,
      click,
      confirm,
      response: () => response,
      resetResponse: () => {
        response = new Subject();
      },
    };
  }

  it('normalizes exercise labels, renders expected result as read-only math, and hides version UUIDs', () => {
    const { element, click } = mount();
    const buttons = [...element.querySelectorAll('nav button')];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'Ejercicio 1',
      'Ejercicio 3a',
      'Ejercicio 3b',
      'Ejercicio 5',
      'Ejercicio 5a',
    ]);
    expect(element.textContent).not.toContain(BASE_VERSION);
    expect(element.textContent).not.toContain('\\circ');
    expect(element.textContent).not.toContain('\\frac');
    expect(element.querySelector('app-equation-editor')).toBeNull();
    expect(element.querySelector('.statement')?.textContent).toContain('Calcular la composición');
    expect(element.querySelector('mfrac')).not.toBeNull();
    expect(element.querySelector('msqrt')).not.toBeNull();
    click('Ejercicio 3a', 'nav button');
    expect(element.querySelector('munder')).not.toBeNull();
    click('Ejercicio 3b', 'nav button');
    expect(element.querySelector('nav [aria-pressed="true"]')).toBe(buttons[2]);
    expect(element.querySelectorAll('article.exercise')).toHaveLength(1);
    expect(element.querySelector('.current math')?.textContent).toBe('x=2');
    expect(element.querySelector('.statement button')?.textContent).toContain('enunciado original');
  });

  it('edits only the exercise weight while displaying the expected result read-only', () => {
    const { element, click, confirm, response, resetResponse, fixture } = mount();
    click('Asignar puntaje', '[aria-label="Asignar puntaje de Ejercicio 1"]');
    expect(element.querySelector('app-equation-editor')).toBeNull();
    const inputs = element.querySelectorAll<HTMLInputElement>('.criterion-fields input');
    expect(inputs).toHaveLength(1);
    const maximum = inputs[0];
    expect(element.textContent).not.toContain('\\circ');
    maximum.value = '4';
    maximum.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    click('Guardar y siguiente');
    expect(confirm).toHaveBeenCalledExactlyOnceWith(SCOPE, {
      baseVersion: BASE_VERSION,
      exerciseId: 'exercise-1',
      idempotencyKey: expect.any(String),
      steps: EXAM.referencia[0].pasos,
      resultCriterion: {
        resultadoEsperado: '(f \\circ g)(x) = \\frac{2x^2+6x+5}{x^2+3x+2}',
        puntajeMaximo: 4,
      },
    });

    response().error(new Error('Untrusted technical message'));
    fixture.detectChanges();
    expect(element.textContent).toContain('Conservamos tu valor');
    expect(element.textContent).not.toContain('Untrusted technical message');

    resetResponse();
    click('Guardar y siguiente');
    expect(confirm.mock.calls[1]).toEqual(confirm.mock.calls[0]);

    const revised = structuredClone(EXAM);
    revised.referenciaVersion = NEXT_VERSION;
    revised.referencia[0].criterioResultado = {
      resultadoEsperado: '(f \\circ g)(x) = \\frac{2x^2+6x+5}{x^2+3x+2}',
      puntajeMaximo: 4,
    };
    response().next({ type: 'confirmed', exam: revised });
    response().complete();
    fixture.detectChanges();
    expect(element.querySelector('.editor h4')?.textContent).toContain('Ejercicio 3a');
    expect(element.textContent).toContain('4 puntos');
  });

  it('requires a choice before publishing a weight changed by both sessions', () => {
    const { element, click, confirm, fixture } = mount();
    click('Asignar puntaje', '[aria-label="Asignar puntaje de Ejercicio 1"]');
    const maximum = element.querySelector<HTMLInputElement>('.criterion-fields input')!;
    maximum.value = '2,5';
    maximum.dispatchEvent(new Event('input'));
    const latest = structuredClone(EXAM);
    latest.referenciaVersion = NEXT_VERSION;
    latest.referencia[0].criterioResultado = {
      resultadoEsperado: '(f \\circ g)(x) = \\frac{2x^2+6x+5}{x^2+3x+2}',
      puntajeMaximo: 2,
    };
    fixture.componentRef.setInput('exam', latest);
    fixture.detectChanges();
    click('Aplicar a los datos actuales');
    click('Guardar y siguiente');
    expect(confirm).not.toHaveBeenCalled();
    click('Conservar mi valor');
    click('Guardar y siguiente');
    expect(confirm).toHaveBeenCalledWith(
      SCOPE,
      expect.objectContaining({
        baseVersion: NEXT_VERSION,
        resultCriterion: {
          resultadoEsperado: '(f \\circ g)(x) = \\frac{2x^2+6x+5}{x^2+3x+2}',
          puntajeMaximo: 2.5,
        },
      }),
    );
  });

  it('projects the accumulated points without counting a replaced weight twice', () => {
    const exam = structuredClone(EXAM);
    exam.puntajeMaximo = 20;
    exam.referencia[0].criterioResultado!.puntajeMaximo = 4;
    exam.referencia[1].criterioResultado!.puntajeMaximo = 5;
    const { element, click, fixture } = mount(exam);
    click('Editar puntaje', '[aria-label="Asignar puntaje de Ejercicio 1"]');
    const field = element.querySelector<HTMLInputElement>('.criterion-fields input')!;
    field.value = '2,75';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(element.querySelector('[data-testid=weight-total]')?.textContent).toContain('7,75 de 20 puntos');
    expect(element.querySelector<HTMLButtonElement>('nav button[aria-pressed=false]')?.disabled).toBe(true);
    expect(exam.referencia[0].criterioResultado?.puntajeMaximo).toBe(4);
  });

  it('does not offer weight editing on a grouping exercise', () => {
    const { element, click } = mount();
    click('Ejercicio 5', 'nav button');
    expect(element.querySelector('.exercise h3')?.textContent).toContain('Ejercicio 5');
    expect(
      element.querySelector('[aria-label="Asignar puntaje de Ejercicio 5"]'),
    ).toBeNull();
  });

  it('prompts for missing per-exercise weights and hides the banner once all exercises have weights', () => {
    const exam = structuredClone(EXAM);
    exam.puntajeMaximo = 20;
    exam.referencia[0].criterioResultado = { resultadoEsperado: '\\frac{1}{2}', puntajeMaximo: 5 };
    const { element, fixture } = mount(exam);
    const prompt = element.querySelector('[data-testid="missing-weights-prompt"]');
    expect(prompt?.textContent).toContain('3 de 4 ejercicios sin puntaje máximo');
    expect(element.querySelector('[data-testid=weight-total]')?.textContent).toContain('5 de 20 puntos');

    const complete = structuredClone(exam);
    for (const exercise of complete.referencia) {
      if (exercise.claveEjercicio !== '5') {
        exercise.criterioResultado = { resultadoEsperado: 'x=1', puntajeMaximo: 5 };
      }
    }
    fixture.componentRef.setInput('exam', complete);
    fixture.detectChanges();
    expect(element.querySelector('[data-testid="missing-weights-prompt"]')).toBeNull();
    expect(element.querySelector('[data-testid="weights-mismatch-warning"]')).toBeNull();
  });

  it.each<[string, number | null | undefined]>([
    ['1,5', 1.5],
    ['1.25', 1.25],
    ['', null],
    ['1000', 1000],
    ['1.234', undefined],
    ['0x10', undefined],
    ['1e2', undefined],
    ['0', undefined],
    ['-1', undefined],
    ['1000.01', undefined],
  ])('validates a maximum entered as %j before saving', (text, points) => {
    const { element, click, confirm, fixture } = mount();
    click('Asignar puntaje', '[aria-label="Asignar puntaje de Ejercicio 1"]');
    const maximum = element.querySelector<HTMLInputElement>('.criterion-fields input')!;
    maximum.value = text;
    maximum.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    click('Guardar y siguiente');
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
              resultadoEsperado: '(f \\circ g)(x) = \\frac{2x^2+6x+5}{x^2+3x+2}',
              puntajeMaximo: points,
            },
          }),
        );
      }
    });

  it('allows confirming expected result and maximum together when criterioResultado is null and reopens with the new version', () => {
    const exam = structuredClone(EXAM);
    exam.referencia[2].criterioResultado = null;
    exam.referencia[2].pasos = [{ numero: 1, latex: 'x+'.repeat(300) + '1' }];

    const { element, click, confirm, response, resetResponse, fixture } = mount(exam);
    click('Ejercicio 3b', 'nav button');
    click('Asignar puntaje', '[aria-label="Asignar puntaje de Ejercicio 3b"]');

    const expectedInput = element.querySelector<HTMLTextAreaElement>(
      '[data-testid="input-expected-result"]',
    )!;
    expect(expectedInput).not.toBeNull();
    expect(expectedInput.value).toBe('');
    expect(element.querySelector('[data-testid="criterion-expected-missing"]')).not.toBeNull();

    const maximum = element.querySelector<HTMLInputElement>('.criterion-fields input')!;
    maximum.value = '4';
    maximum.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const submit = [...element.querySelectorAll<HTMLButtonElement>('.editor button')].find(
      (btn) => btn.type === 'submit',
    )!;
    expect(submit.disabled).toBe(true);
    submit.click();
    fixture.detectChanges();
    expect(confirm).not.toHaveBeenCalled();

    expectedInput.value = '\\frac{1}{2}';
    expectedInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(element.querySelector('[data-testid="criterion-expected-missing"]')).toBeNull();
    expect(
      element.querySelector('[data-testid="criterion-expected-preview"] mfrac'),
    ).not.toBeNull();
    expect(submit.disabled).toBe(false);

    submit.click();
    fixture.detectChanges();
    expect(confirm).toHaveBeenCalledExactlyOnceWith(SCOPE, {
      baseVersion: BASE_VERSION,
      exerciseId: 'exercise-3b',
      idempotencyKey: expect.any(String),
      steps: exam.referencia[2].pasos,
      resultCriterion: {
        resultadoEsperado: '\\frac{1}{2}',
        puntajeMaximo: 4,
      },
    });

    const revised = structuredClone(exam);
    revised.referenciaVersion = NEXT_VERSION;
    for (const item of revised.referencia) {
      if (item.claveEjercicio !== '5') {
        item.criterioResultado = {
          resultadoEsperado:
            item.ejercicioId === 'exercise-3b'
              ? '\\frac{1}{2}'
              : (item.criterioResultado?.resultadoEsperado ?? 'x = 1'),
          puntajeMaximo: 4,
        };
      }
    }
    response().next({ type: 'confirmed', exam: revised });
    response().complete();
    fixture.detectChanges();

    resetResponse();
    click('Editar puntaje', '[aria-label="Asignar puntaje de Ejercicio 3b"]');
    const reopenedMaximum = element.querySelector<HTMLInputElement>('.criterion-fields input')!;
    expect(reopenedMaximum.value).toBe('4');
    reopenedMaximum.value = '5';
    reopenedMaximum.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    click('Guardar');

    expect(confirm).toHaveBeenLastCalledWith(
      SCOPE,
      expect.objectContaining({
        baseVersion: NEXT_VERSION,
        exerciseId: 'exercise-3b',
        resultCriterion: {
          resultadoEsperado: '\\frac{1}{2}',
          puntajeMaximo: 5,
        },
      }),
    );
  });

  it('blocks saving a weight when the explicit resultadoEsperado exceeds 512 characters', () => {
    const exam = structuredClone(EXAM);
    exam.referencia[0].criterioResultado = {
      resultadoEsperado: 'a'.repeat(513),
      puntajeMaximo: null,
    };

    const { element, click, confirm, fixture } = mount(exam);
    click('Asignar puntaje', '[aria-label="Asignar puntaje de Ejercicio 1"]');

    expect(element.querySelector('[data-testid="criterion-expected-missing"]')).not.toBeNull();
    const submit = [...element.querySelectorAll<HTMLButtonElement>('.editor button')].find(
      (btn) => btn.type === 'submit',
    )!;
    expect(submit.disabled).toBe(true);
    element.querySelector<HTMLFormElement>('.editor form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('holds the draft until a matching preview and ignores an earlier response after cancellation', () => {
    const first = new Subject<typeof impact>();
    const api = vi.fn(() => of(impact)).mockReturnValueOnce(first);
    const { click, element, fixture, confirm } = mount(EXAM, api);
    const open = () => click('Asignar puntaje', '[aria-label="Asignar puntaje de Ejercicio 1"]');
    open();
    expect(api).toHaveBeenCalledWith(SCOPE.sectionId, SCOPE.examId);
    const submit = () => element.querySelector<HTMLButtonElement>('.editor [type=submit]')!;
    expect(submit().disabled).toBe(true);
    click('Cancelar');
    open();
    first.next({ ...impact, afectados: [] });
    fixture.detectChanges();
    expect(element.textContent).toContain('Cálculo I · 1-2026 · Paralelo A');
    expect(submit().disabled).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('locks inputs synchronously until the next exercise is ready', () => {
    const { click, element, fixture, confirm } = mount();
    click('Asignar puntaje', '[aria-label="Asignar puntaje de Ejercicio 1"]');
    const input = element.querySelector<HTMLInputElement>('.criterion-fields input')!;
    input.value = '4,2';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    element.querySelector<HTMLButtonElement>('.editor [type=submit]')!.click();
    expect(input.matches(':disabled')).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('keeps the weight draft and explains how to unblock a pending PDF', () => {
    const { click, element, fixture, confirm, response } = mount();
    click('Asignar puntaje', '[aria-label="Asignar puntaje de Ejercicio 1"]');
    const input = element.querySelector<HTMLInputElement>('.criterion-fields input')!;
    input.value = '5';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    click('Guardar y siguiente');
    const message = 'Hay un informe pendiente de este examen. Espera a que termine o reintenta el informe antes de guardar.';
    response().error(new HttpErrorResponse({
      status: 409, error: { codigo: 'REFERENCIA_NO_DISPONIBLE', message },
    }));
    fixture.detectChanges();
    expect(element.querySelector('.editor [role=alert]')?.textContent).toContain(message);
    expect(element.querySelector<HTMLInputElement>('.criterion-fields input')?.value).toBe('5');
    expect(element.querySelector<HTMLButtonElement>('.editor [type=submit]')?.disabled).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('keeps unsaved edits across network errors and rejects excluded or unrelated exams', () => {
    const request = new Subject<typeof impact>();
    const api = vi.fn(() => of(impact)).mockReturnValueOnce(request)
      .mockReturnValueOnce(of({ ...impact, afectados: [] }))
      .mockReturnValueOnce(of({ ...impact, afectados: [{ ...impact.afectados[0], examenId: 'otro' }] }));
    const { click, element, fixture, confirm } = mount(EXAM, api);
    click('Asignar puntaje', '[aria-label="Asignar puntaje de Ejercicio 1"]');
    const input = element.querySelector<HTMLInputElement>('.criterion-fields input')!;
    input.value = '5';
    input.dispatchEvent(new Event('input'));
    request.error(new Error());
    fixture.detectChanges();
    for (let i = 0; i < 3; i++) {
      click('Guardar y siguiente');
      expect(confirm).not.toHaveBeenCalled();
      click('Reintentar consulta');
    }
    expect(input.value).toBe('5');
    click('Guardar y siguiente');
    element.querySelector('form')!.dispatchEvent(new Event('submit'));
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('ignores a preview from a different exam after navigation',()=>{
    const request=new Subject<typeof impact>();
    const {fixture,element,click,confirm}=mount(EXAM,vi.fn(()=>of(impact)).mockReturnValueOnce(request));
    click('Asignar puntaje','[aria-label="Asignar puntaje de Ejercicio 1"]');
    fixture.componentRef.setInput('scope',{...SCOPE,examId:'otro'});
    fixture.componentRef.setInput('exam',{...EXAM,id:'otro'});
    fixture.detectChanges();
    request.next(impact);
    fixture.detectChanges();
    expect(element.textContent).not.toContain('Cálculo I · 1-2026 · Paralelo A');
    element.querySelector('form')?.dispatchEvent(new Event('submit'));
    expect(confirm).not.toHaveBeenCalled();
  });
});
