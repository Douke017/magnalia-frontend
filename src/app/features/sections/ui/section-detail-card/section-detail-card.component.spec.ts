import { TestBed } from '@angular/core/testing';
import type { SectionSummary } from '../../data-access/section-summary.model';
import { SectionDetailCardComponent } from './section-detail-card.component';

describe('SectionDetailCardComponent', () => {
  it('shows the subject, code, section and semester independently of HTTP', () => {
    TestBed.configureTestingModule({
      imports: [SectionDetailCardComponent],
    });

    const section: SectionSummary = {
      id: 'aaaa2222-2222-4222-8222-222222222222',
      designacion: 'Paralelo B',
      materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
      semestre: { periodo: '1-2026' },
    };

    const fixture = TestBed.createComponent(SectionDetailCardComponent);
    fixture.componentRef.setInput('section', section);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="detail-subject"]')?.textContent).toContain('Cálculo I');
    expect(el.querySelector('[data-testid="detail-code"]')?.textContent).toContain('MAT-101');
    expect(el.querySelector('[data-testid="detail-designation"]')?.textContent).toContain('Paralelo B');
    expect(el.querySelector('[data-testid="detail-semester"]')?.textContent).toContain('Semestre 1-2026');
  });
});
