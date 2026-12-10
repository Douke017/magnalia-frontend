import { TestBed } from '@angular/core/testing';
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
    expect(
      exercises.map((exercise) => exercise.querySelector('h3')?.textContent?.trim()),
    ).toEqual(['Ejercicio A', 'Ejercicio B']);
    const rows = Array.from(exercises[0].querySelectorAll('li'));
    expect(rows.map((row) => row.querySelector('strong')?.textContent?.trim())).toEqual([
      'Paso 1',
      'Paso 2',
      'Paso 3',
    ]);
    expect(rows[0].textContent).toContain('Lectura legible');
    expect(rows[1].textContent).toContain('Lectura dudosa');
    expect(rows[1].querySelector('code')?.textContent).toBe('x=2');
    expect(rows[2].textContent).toContain('Fragmento ilegible / no transcrito');
    expect(rows[2].querySelector('code')).toBeNull();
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
    const buttons = Array.from(panel.querySelectorAll('button'));
    expect(buttons[1].getAttribute('aria-label')).toBe('Ver página 2, paso 2, Ejercicio A');
    expect(panel.querySelector('[aria-current]')).toBeNull();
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
});
