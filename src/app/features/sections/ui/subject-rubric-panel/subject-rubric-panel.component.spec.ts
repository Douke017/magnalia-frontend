import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { SubjectRubricPanelComponent } from './subject-rubric-panel.component';

describe('SubjectRubricPanelComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [SubjectRubricPanelComponent],
    });
  });

  it('renders editable criteria, emits field patches, and displays affected exams before confirmation', () => {
    const fixture = TestBed.createComponent(SubjectRubricPanelComponent);
    const patchSpy = vi.fn();
    const confirmSpy = vi.fn();
    fixture.componentRef.setInput('state', {
      type: 'loaded',
      rubric: {
        docenteMateriaId: 'bbbb2222-2222-4222-8222-222222222222',
        materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
        confirmada: false,
        confirmadaEn: null,
        rubricaHash: null,
        criterios: [],
      },
    });
    fixture.componentRef.setInput('drafts', [
      {
        draftKey: 'draft-1',
        grupoCodigo: 'GENERAL',
        nombre: 'Planteamiento',
        descripcion: 'Formula correctamente el modelo.',
        activo: true,
      },
    ]);
    fixture.componentRef.setInput('preview', {
      type: 'ready',
      impact: {
        impactoHash: 'b'.repeat(64),
      tipoCambio: 'RUBRICA_ASIGNATURA',
        docenteMateriaId: 'bbbb2222-2222-4222-8222-222222222222',
        materia: { codigo: 'MAT-101', nombre: 'Cálculo I' },
        semestreVigente: {
          id: '11111111-1111-4111-8111-111111111111',
          periodo: '1-2026',
        },
        afectados: [
          {
            examenId: 'e1111111-1111-4111-8111-111111111111',
            titulo: 'Primer Parcial',
            paraleloId: 'aaaa2222-2222-4222-8222-222222222222',
            designacion: 'Paralelo 1',
            estadoCiclo: 'ABIERTO',
            puntajeTotal: 20,
          },
        ],
        excluidosCerrados: [
          {
            examenId: 'e2222222-2222-4222-8222-222222222222',
            titulo: 'Examen Cerrado P2',
            paraleloId: 'aaaa3333-3333-4333-8333-333333333333',
            designacion: 'Paralelo 2',
            estadoCiclo: 'CERRADO',
            puntajeTotal: 20,
          },
        ],
      },
    });
    fixture.componentRef.setInput('save', { type: 'idle' });
    fixture.componentRef.setInput('activeCount', 1);
    fixture.componentRef.setInput('validationError', null);
    fixture.componentRef.setInput('hasDirtyChanges', true);

    fixture.componentInstance.patchCriterion.subscribe(patchSpy);
    fixture.componentInstance.confirmSave.subscribe(confirmSpy);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(
      host.querySelector('[data-testid="rubric-status-badge"]')?.textContent,
    ).toContain('Plantilla editable');
    expect(
      host.querySelector('[data-testid="list-rubric-affected-exams"]')
        ?.textContent,
    ).toContain('Primer Parcial');
    expect(
      host.querySelector('[data-testid="rubric-excluded-closed-count"]')
        ?.textContent,
    ).toContain('1');
    expect(host.textContent).toContain('Alcance general');

    const nameInput = host.querySelector(
      '[data-testid="input-rubric-name-1"]',
    ) as HTMLInputElement;
    nameInput.value = 'Planteamiento exacto';
    nameInput.dispatchEvent(new Event('input'));
    expect(patchSpy).toHaveBeenCalledWith({
      draftKey: 'draft-1',
      patch: { nombre: 'Planteamiento exacto' },
    });

    const confirmBtn = host.querySelector(
      '[data-testid="btn-confirm-save-rubric"]',
    ) as HTMLButtonElement;
    confirmBtn.click();
    expect(confirmSpy).toHaveBeenCalledTimes(1);

    const scopeNote = () => host.querySelector('[data-testid="rubric-specific-scope-note"]');
    expect(scopeNote()).toBeNull();
    const general = fixture.componentInstance.drafts()[0]!;
    const specific = { ...general, draftKey: 'draft-2', grupoCodigo: 'HEREDADO' };
    fixture.componentRef.setInput('drafts', [general, specific]);
    fixture.detectChanges();
    expect(scopeNote()?.textContent).toContain('los ejercicios nuevos pertenecen al grupo general');
    expect(scopeNote()?.textContent).toContain('no se envían al modelo si no tienen ejercicios vinculados');
    fixture.componentRef.setInput('drafts', [general, { ...specific, activo: false }]);
    fixture.detectChanges();
    expect(scopeNote()).toBeNull();
  });
});
