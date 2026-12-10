import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { SectionSummary } from '../../data-access/section-summary.model';
import { SectionCardComponent } from './section-card.component';

describe('SectionCardComponent', () => {
  it('renders the whole card as an accessible link with subject, code, designation and semester', () => {
    TestBed.configureTestingModule({
      imports: [SectionCardComponent],
      providers: [provideRouter([])],
    });

    const section: SectionSummary = {
      id: 'aaaa2222-2222-4222-8222-222222222222',
      designacion: 'Paralelo B',
      materia: {
        codigo: 'MAT-101',
        nombre: 'Cálculo Diferencial e Integral en Varias Variables',
      },
      semestre: { periodo: '1-2026' },
    };

    const fixture = TestBed.createComponent(SectionCardComponent);
    fixture.componentRef.setInput('section', section);
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector(
      `a[data-testid="section-${section.id}"]`,
    ) as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.getAttribute('href')).toBe(`/paralelos/${section.id}`);
    expect(link.getAttribute('aria-label')).toContain(section.materia.nombre);
    expect(link.getAttribute('aria-label')).toContain('Paralelo B');
    expect(link.textContent).toContain('MAT-101');
    expect(link.textContent).toContain('Semestre 1-2026');
  });
});
