import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { TranscribedStep } from '../../data-access/exams-contract.types';
import { TranscriptionPanelComponent } from './transcription-panel.component';

describe('TranscriptionPanelComponent', () => {
  it('groups exercises, orders steps by page and shows uncertain and unreadable text', () => {
    const steps: readonly TranscribedStep[] = [
      { ejercicio: 'Ejercicio A', paso: 3, pagina: 2, latex: null, lectura: 'DUDOSA' },
      { ejercicio: 'Ejercicio B', paso: 1, pagina: 1, latex: 'y=3', lectura: 'LEGIBLE' },
      { ejercicio: 'Ejercicio A', paso: 2, pagina: 1, latex: 'x=2', lectura: 'DUDOSA' },
      { ejercicio: 'Ejercicio A', paso: 1, pagina: 1, latex: '2x=4', lectura: 'LEGIBLE' },
    ];
    const fixture = TestBed.createComponent(TranscriptionPanelComponent);
    fixture.componentRef.setInput('steps', steps);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const exercises = Array.from(panel.querySelectorAll('.exercise'));
    expect(exercises.map((exercise) => exercise.querySelector('h3')?.textContent?.trim())).toEqual([
      'Ejercicio A',
    ]);
    const rows = Array.from(exercises[0].querySelectorAll('li'));
    expect(rows[0].querySelector('math')?.textContent).toBe('2x=4');
    expect(exercises[0].textContent).not.toMatch(/Paso\s+\d+/u);
    expect(rows[1].textContent).toContain('Lectura dudosa');
    expect(rows[1].querySelector('math')?.textContent).toBe('x=2');
    expect(rows[2].textContent).toContain('Fragmento ilegible / no transcrito');
    expect(rows[2].querySelector('math')).toBeNull();
  });

  it('emits the manuscript page and highlights the page selected by the parent', () => {
    const fixture = TestBed.createComponent(TranscriptionPanelComponent);
    const steps: readonly TranscribedStep[] = [
      { ejercicio: 'Ejercicio A', paso: 1, pagina: 1, latex: 'x=1', lectura: 'LEGIBLE' },
      { ejercicio: 'Ejercicio A', paso: 2, pagina: 2, latex: 'x=2', lectura: 'LEGIBLE' },
    ];
    fixture.componentRef.setInput('steps', steps);
    const pages: number[] = [];
    fixture.componentInstance.selectPage.subscribe((page) => pages.push(page));
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const buttons = Array.from(
      panel.querySelectorAll<HTMLButtonElement>('.exercise__pages button'),
    );
    expect(buttons[1].getAttribute('aria-label')).toBe('Ver página 2 · Ejercicio A');
    expect(panel.querySelector('[aria-current="page"]')).toBeNull();
    buttons[1].click();
    expect(pages).toEqual([2]);

    fixture.componentRef.setInput(
      'steps',
      steps.map((step) => ({ ...step })),
    );
    fixture.componentRef.setInput('activePage', 2);
    fixture.detectChanges();
    expect(panel.querySelector('[aria-current="page"]')).toBe(buttons[1]);
  });

  it('renders formulas and keeps the original page available at the exercise header', () => {
    const formulas = [
      String.raw`\lim_{x \to \infty} \left(\frac{3x^2 + x - 1}{3x^2 - 2}\right)^{2x+1} \longrightarrow \left(1 + \frac{1}{n}\right)^n`,
      String.raw`\begin{array}{l|l} 3x^2 + x - 1 & 3x^2 + 0 - 2 \\ -3x^2 \; 0 + 2 & 1 \\ \hline x + 1 & \end{array}`,
      String.raw`\lim_{x \to 0} \frac{\sqrt{1+x} - \sqrt{1-x}}{x} = \lim_{x \to 0} \frac{\sqrt{1+0} - \sqrt{1-0}}{0} = \frac{0}{0} \to \text{indeterminacion\text{}}`,
      String.raw`f(t) = \begin{cases} \frac{3t+10}{t} & \text{si } 0 < t \le 20 \\ at - \frac{193}{2} & \text{si } t > 20 \end{cases}\text{}`,
      String.raw`F(x) = \begin{cases} 2x - a & x < -3 \\ ax + b & -3 \le x \le 3 \\ b - 5x & x > 3 \end{cases}, \text{ hallar } a \text{ y } b`,
      '\\text{El valor de \\',
    ];
    const fixture = TestBed.createComponent(TranscriptionPanelComponent);
    fixture.componentRef.setInput(
      'steps',
      formulas.map((latex, index): TranscribedStep => ({
        ejercicio: 'Ejercicio',
        paso: index + 1,
        pagina: 2,
        latex,
        lectura: 'LEGIBLE',
      })),
    );
    const selected = vi.fn();
    fixture.componentInstance.selectPage.subscribe(selected);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const rows = Array.from(panel.querySelectorAll('.exercise li'));
    expect(rows[0].querySelector('munder')).not.toBeNull();
    expect(rows[0].textContent).toContain('⟶');
    expect(rows[1].querySelectorAll('mtr')).toHaveLength(3);
    expect(rows[1].querySelectorAll('mtd')).toHaveLength(6);
    expect(rows[1].querySelector('mtr:last-child mtd')?.getAttribute('style')).toContain(
      'border-block-start',
    );
    expect(rows[2].querySelectorAll('msqrt')).toHaveLength(4);
    expect(rows[2].textContent).toContain('indeterminacion');
    expect(rows[3].querySelectorAll('mtable mtr')).toHaveLength(2);
    expect(rows[3].textContent).toContain('{');
    expect(rows[4].querySelectorAll('mtable mtr')).toHaveLength(3);
    expect(panel.textContent).not.toContain('\\');
    expect(panel.textContent?.match(/No se pudo mostrar esta fórmula/g)).toHaveLength(1);
    expect(rows[5].querySelector('button')).toBeNull();
    const original = panel.querySelector<HTMLButtonElement>('.exercise__pages button');
    expect(original?.getAttribute('aria-label')).toContain('Ver página 2');
    original?.click();
    expect(selected).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('filters by numbered exercise or subpart and shows only its own pages', () => {
    const fixture = TestBed.createComponent(TranscriptionPanelComponent);
    const labels = ['1', '2', 'Ejercicio 3.a', '3a', '3b', '5', '4', '5a', '5.1', '5.2'];
    fixture.componentRef.setInput(
      'steps',
      labels.map((ejercicio, index): TranscribedStep => ({
        ejercicio,
        paso: index + 1,
        pagina: [1, 1, 3, 3, 2, 2, 2, 2, 3, 3][index],
        latex: 'x=' + (index + 1),
        lectura: 'LEGIBLE',
      })),
    );
    fixture.detectChanges();
    const panel: HTMLElement = fixture.nativeElement;
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>('nav button')];
    expect(buttons.map((button) => button.textContent.trim())).toEqual([
      'Ejercicio 1',
      'Ejercicio 2',
      'Ejercicio 3a',
      'Ejercicio 3b',
      'Ejercicio 4',
      'Ejercicio 5',
      'Ejercicio 5.1',
      'Ejercicio 5.2',
      'Ejercicio 5a',
    ]);
    expect(new Set(buttons.map((button) => button.id)).size).toBe(buttons.length);
    buttons[2].click();
    fixture.detectChanges();
    expect(panel.querySelectorAll('.exercise')).toHaveLength(1);
    expect(panel.querySelector('h3')?.id).toBe('cuadernillo-ejercicio-3a');
    expect(panel.querySelectorAll('nav [aria-pressed="true"]')).toHaveLength(1);
    expect(panel.querySelector('.exercise__pages')?.textContent?.trim()).toBe('Página 3');
    expect([...panel.querySelectorAll('math')].map((formula) => formula.textContent)).toEqual([
      'x=3',
      'x=4',
    ]);
    buttons[3].click();
    fixture.detectChanges();
    expect(panel.querySelector('.exercise__pages')?.textContent?.trim()).toBe('Página 2');
    expect(panel.querySelector('math')?.textContent).toBe('x=5');
  });

  it('keeps a repeated number without a link out of the closed exercise', () => {
    const fixture = TestBed.createComponent(TranscriptionPanelComponent);
    fixture.componentRef.setInput('steps', [
      {
        pasoId: 'a',
        ejercicioId: 'two',
        ejercicio: '2',
        paso: 1,
        pagina: 1,
        latex: 'a',
        lectura: 'LEGIBLE',
      },
      {
        pasoId: 'b',
        ejercicioId: null,
        ejercicio: '2',
        paso: 2,
        pagina: 3,
        latex: 'b',
        lectura: 'LEGIBLE',
      },
    ]);
    fixture.detectChanges();
    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.querySelectorAll('.exercise')).toHaveLength(1);
    expect(panel.querySelector('math')?.textContent).toBe('a');
    panel.querySelectorAll<HTMLButtonElement>('nav button')[1].click();
    fixture.detectChanges();
    const unknown = panel.querySelector('.exercise');
    expect(unknown?.querySelector('h3')?.textContent).toBe('Sin identificar');
    expect(unknown?.querySelector('math')?.textContent).toBe('b');
    expect(unknown?.textContent).toContain('2 · Paso 2');
    expect(panel.textContent).not.toContain('asignar los pasos');
  });

  it('groups orphan labels and unidentified fragments under one notice', () => {
    const fixture = TestBed.createComponent(TranscriptionPanelComponent);
    fixture.componentRef.setInput(
      'steps',
      ['a', 'Sin identificar', 'B)', ''].map((ejercicio, index): TranscribedStep => ({
        ejercicio,
        paso: index + 1,
        pagina: 3,
        latex: null,
        lectura: 'DUDOSA',
      })),
    );
    fixture.detectChanges();
    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.querySelector('nav')).toBeNull();
    expect([...panel.querySelectorAll('h3')].map((h) => h.textContent.trim())).toEqual([
      'Sin identificar',
    ]);
    expect(panel.querySelectorAll('.exercise__notice')).toHaveLength(1);
    expect(panel.querySelector('.exercise__notice')?.textContent).toContain(
      'No se pudo identificar',
    );
    expect(panel.querySelectorAll('.exercise__pages button')).toHaveLength(1);
    expect(panel.querySelectorAll('.transcription-line')).toHaveLength(4);
  });

  it('renders archived Round 3 matrices, original vs revised step history, and step region actions', () => {
    const step1 = String.raw`\left\{\begin{matrix}x-2y=3\\-2x+6y=-5\end{matrix}\right.\Rightarrow\left[\begin{array}{cc|c}1&-2&3\\-2&6&-5\end{array}\right]`;
    const step7 = String.raw`\left[\begin{array}{cc|c}1&0&4\\0&1&1/2\end{array}\right]\Rightarrow\begin{matrix}x=4\\y=\frac{1}{2}\end{matrix}`;
    const steps: readonly TranscribedStep[] = [
      {
        pasoId: 's1',
        ejercicioId: 'ex1',
        ejercicio: '1',
        paso: 1,
        pagina: 1,
        latex: step1,
        lectura: 'LEGIBLE',
        region: { x: 80, y: 110, ancho: 720, alto: 140 },
      },
      {
        pasoId: 's5',
        ejercicioId: 'ex1',
        corregido: true,
        latexOriginal: null,
        ejercicio: '1',
        paso: 5,
        pagina: 1,
        latex: String.raw`\left[\begin{array}{cc|c}1&-2&3\\0&1&\frac{1}{2}\end{array}\right]`,
        lectura: 'LEGIBLE',
      },
      {
        pasoId: 's7',
        ejercicioId: 'ex1',
        ejercicio: '1',
        paso: 7,
        pagina: 1,
        latex: step7,
        lectura: 'LEGIBLE',
      },
    ];

    const fixture = TestBed.createComponent(TranscriptionPanelComponent);
    fixture.componentRef.setInput('steps', steps);
    fixture.componentRef.setInput('canEdit', true);
    const viewed: TranscribedStep[] = [];
    fixture.componentInstance.viewStep.subscribe((item) => viewed.push(item));
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    expect(panel.textContent).not.toContain('No se pudo mostrar esta fórmula');
    expect(panel.querySelectorAll('.edit-step')).toHaveLength(3);
    expect(panel.querySelector('[data-testid="step-original-reading"]')?.textContent).toContain(
      'Sin transcripción inicial (lectura dudosa)',
    );

    const regionButtons = panel.querySelectorAll<HTMLButtonElement>('.view-step-region');
    expect(regionButtons[0].textContent?.trim()).toBe('Ver sección');
    expect(regionButtons[1].textContent?.trim()).toBe('Ver sección');
    regionButtons[0].click();
    expect(viewed).toEqual([steps[0]]);
  });
});
