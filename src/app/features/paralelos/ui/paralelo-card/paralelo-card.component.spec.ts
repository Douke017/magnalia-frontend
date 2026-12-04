import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ParaleloResumen } from '../../data-access/paralelo-resumen.model';
import { ParaleloCardComponent } from './paralelo-card.component';

describe('ParaleloCardComponent', () => {
  it('renderiza la tarjeta completa como enlace accesible con materia, codigo, designacion y semestre', () => {
    TestBed.configureTestingModule({
      imports: [ParaleloCardComponent],
      providers: [provideRouter([])],
    });

    const paralelo: ParaleloResumen = {
      id: 'aaaa2222-2222-4222-8222-222222222222',
      designacion: 'Paralelo B',
      materia: {
        codigo: 'MAT-101',
        nombre: 'Cálculo Diferencial e Integral en Varias Variables',
      },
      semestre: { periodo: '1-2026' },
    };

    const fixture = TestBed.createComponent(ParaleloCardComponent);
    fixture.componentRef.setInput('paralelo', paralelo);
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector(
      `a[data-testid="paralelo-${paralelo.id}"]`,
    ) as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.getAttribute('href')).toBe(`/paralelos/${paralelo.id}`);
    expect(link.getAttribute('aria-label')).toContain(paralelo.materia.nombre);
    expect(link.getAttribute('aria-label')).toContain('Paralelo B');
    expect(link.textContent).toContain('MAT-101');
    expect(link.textContent).toContain('Semestre 1-2026');
  });
});
