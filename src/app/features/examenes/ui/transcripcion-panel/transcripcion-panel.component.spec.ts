import { TestBed } from '@angular/core/testing';
import type { PasoTranscrito } from '../../data-access/examenes-contract.types';
import { TranscripcionPanelComponent } from './transcripcion-panel.component';

describe('TranscripcionPanelComponent', () => {
  it('agrupa ejercicios, ordena los pasos por página y muestra las lecturas dudosas e ilegibles', () => {
    const pasos: readonly PasoTranscrito[] = [
      { ejercicio: 'Ejercicio A', paso: 3, pagina: 2, latex: null, lectura: 'DUDOSA' },
      { ejercicio: 'Ejercicio B', paso: 1, pagina: 1, latex: 'y=3', lectura: 'LEGIBLE' },
      { ejercicio: 'Ejercicio A', paso: 2, pagina: 1, latex: 'x=2', lectura: 'DUDOSA' },
      { ejercicio: 'Ejercicio A', paso: 1, pagina: 1, latex: '2x=4', lectura: 'LEGIBLE' },
    ];
    const fixture = TestBed.createComponent(TranscripcionPanelComponent);
    fixture.componentRef.setInput('pasos', pasos);
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const ejercicios = Array.from(panel.querySelectorAll('.ejercicio'));
    expect(
      ejercicios.map((ejercicio) => ejercicio.querySelector('h3')?.textContent?.trim()),
    ).toEqual(['Ejercicio A', 'Ejercicio B']);
    const filas = Array.from(ejercicios[0].querySelectorAll('li'));
    expect(filas.map((fila) => fila.querySelector('strong')?.textContent?.trim())).toEqual([
      'Paso 1',
      'Paso 2',
      'Paso 3',
    ]);
    expect(filas[0].textContent).toContain('Lectura legible');
    expect(filas[1].textContent).toContain('Lectura dudosa');
    expect(filas[1].querySelector('code')?.textContent).toBe('x=2');
    expect(filas[2].textContent).toContain('Fragmento ilegible / no transcrito');
    expect(filas[2].querySelector('code')).toBeNull();
  });

  it('emite la página del manuscrito y marca la que el padre selecciona', () => {
    const fixture = TestBed.createComponent(TranscripcionPanelComponent);
    const pasos: readonly PasoTranscrito[] = [
      { ejercicio: 'Ejercicio A', paso: 1, pagina: 1, latex: 'x=1', lectura: 'LEGIBLE' },
      { ejercicio: 'Ejercicio A', paso: 2, pagina: 2, latex: 'x=2', lectura: 'LEGIBLE' },
    ];
    fixture.componentRef.setInput('pasos', pasos);
    const paginas: number[] = [];
    fixture.componentInstance.seleccionarPagina.subscribe((pagina) => paginas.push(pagina));
    fixture.detectChanges();

    const panel: HTMLElement = fixture.nativeElement;
    const botones = Array.from(panel.querySelectorAll('button'));
    expect(botones[1].getAttribute('aria-label')).toBe('Ver página 2, paso 2, Ejercicio A');
    expect(panel.querySelector('[aria-current]')).toBeNull();
    botones[1].click();
    expect(paginas).toEqual([2]);

    fixture.componentRef.setInput(
      'pasos',
      pasos.map((paso) => ({ ...paso })),
    );
    fixture.componentRef.setInput('paginaActiva', 2);
    fixture.detectChanges();
    expect(panel.querySelector('[aria-current="page"]')).toBe(botones[1]);
  });
});
