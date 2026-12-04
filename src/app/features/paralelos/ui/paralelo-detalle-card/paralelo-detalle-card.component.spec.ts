import { TestBed } from '@angular/core/testing';
import type { ParaleloResumen } from '../../data-access/paralelo-resumen.model';
import { ParaleloDetalleCardComponent } from './paralelo-detalle-card.component';

describe('ParaleloDetalleCardComponent', () => {
  it('muestra materia, codigo, paralelo y semestre sin depender de HTTP', () => {
    TestBed.configureTestingModule({
      imports: [ParaleloDetalleCardComponent],
    });

    const paralelo: ParaleloResumen = {
      id: 'aaaa2222-2222-4222-8222-222222222222',
      designacion: 'Paralelo B',
      materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
      semestre: { periodo: '1-2026' },
    };

    const fixture = TestBed.createComponent(ParaleloDetalleCardComponent);
    fixture.componentRef.setInput('paralelo', paralelo);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="detalle-materia"]')?.textContent).toContain('Cálculo I');
    expect(el.querySelector('[data-testid="detalle-codigo"]')?.textContent).toContain('MAT-101');
    expect(el.querySelector('[data-testid="detalle-designacion"]')?.textContent).toContain('Paralelo B');
    expect(el.querySelector('[data-testid="detalle-semestre"]')?.textContent).toContain('Semestre 1-2026');
  });
});
