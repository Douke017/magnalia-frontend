import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { bookletProgress, referenceProgress } from './processing-progress';
import { ProcessingProgressComponent } from './processing-progress.component';

describe('processing milestones', () => {
  it('distinguishes the combined solution request from actual completion', () => {
    expect(referenceProgress('UPLOADING', 0)?.step).toBe(0);
    expect(referenceProgress('EN_COLA', 1000)?.step).toBe(0);
    expect(referenceProgress('PROCESANDO', 5)).toMatchObject({ step: 1, estimated: true });
    expect(referenceProgress('PROCESANDO', 25)).toMatchObject({ step: 2, estimated: true });
    expect(referenceProgress('PROCESANDO', 700)?.percent).toBeLessThan(100);
    expect(referenceProgress('FALLIDA', 700)).toBeNull();
    expect(referenceProgress('REQUIERE_REVISION', 0)).toBeNull();
    expect(referenceProgress('LISTA', 0)?.percent).toBe(100);
  });

  it('measures local pages, respects waiting and never advances on a timer alone', () => {
    expect(
      bookletProgress('LOCAL', 0, { total: 4, ready: 2, failed: 0, busy: true }),
    ).toMatchObject({ step: 0, percent: 13 });
    expect(bookletProgress('EN_COLA', 100)?.step).toBe(1);
    expect(bookletProgress('TRANSCRIBIENDO', 1000)?.step).toBe(2);
    expect(bookletProgress('ESPERA_REFERENCIA', 1000)).toEqual(
      bookletProgress('ESPERA_REFERENCIA', 1),
    );
    expect(bookletProgress('COMPARANDO', 2)?.step).toBe(3);
    expect(bookletProgress('GENERANDO_PDF', 1000)?.percent).toBeLessThan(100);
    expect(bookletProgress('FALLIDO', 1000)).toBeNull();
    expect(bookletProgress('REQUIERE_REVISION', 0)).toBeNull();
    expect(bookletProgress('LISTO', 0)?.percent).toBe(100);
  });

  it('shows accessible progress and removes stale progress on failure', async () => {
    const fixture = TestBed.createComponent(ProcessingProgressComponent);
    fixture.componentRef.setInput('booklet', 'TRANSCRIBIENDO');
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelectorAll('li')).toHaveLength(4);
    expect(host.querySelector('[aria-current=step]')?.textContent).toContain('Transcribiendo');
    expect(host.querySelector('progress')?.getAttribute('aria-valuetext')).toContain('estimado');
    fixture.componentRef.setInput('booklet', 'FALLIDO');
    fixture.detectChanges();
    expect(host.querySelector('progress')).toBeNull();
    fixture.destroy();
  });
});
