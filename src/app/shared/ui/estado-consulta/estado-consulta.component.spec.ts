import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { EstadoConsultaComponent } from './estado-consulta.component';

describe('EstadoConsultaComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [EstadoConsultaComponent],
      providers: [provideRouter([])],
    });
  });

  it('anuncia estado de carga con role status sin depender de HTTP', () => {
    const fixture = TestBed.createComponent(EstadoConsultaComponent);
    fixture.componentRef.setInput('variante', 'cargando');
    fixture.componentRef.setInput('titulo', 'Cargando paralelos…');
    fixture.componentRef.setInput('nivelEncabezado', 'p');
    fixture.componentRef.setInput('testId', 'estado-cargando');
    fixture.detectChanges();

    const section = fixture.nativeElement.querySelector(
      '[data-testid="estado-cargando"]',
    ) as HTMLElement;
    expect(section).toBeTruthy();
    expect(section.getAttribute('role')).toBe('status');
    expect(section.getAttribute('aria-live')).toBe('polite');
    expect(section.getAttribute('aria-busy')).toBe('true');
    expect(section.textContent).toContain('Cargando paralelos…');
  });

  it('anuncia errores con role alert y emite la accion al pulsar el boton', () => {
    const fixture = TestBed.createComponent(EstadoConsultaComponent);
    const spy = vi.fn();
    fixture.componentRef.setInput('variante', 'error');
    fixture.componentRef.setInput('titulo', 'No se pudieron cargar los paralelos');
    fixture.componentRef.setInput('mensaje', 'Intenta nuevamente.');
    fixture.componentRef.setInput('textoAccion', 'Reintentar');
    fixture.componentRef.setInput('accionTestId', 'btn-reintentar');
    fixture.componentInstance.accion.subscribe(spy);
    fixture.detectChanges();

    const section = fixture.nativeElement.querySelector('section') as HTMLElement;
    expect(section.getAttribute('role')).toBe('alert');
    expect(section.getAttribute('aria-live')).toBe('assertive');

    const btn = fixture.nativeElement.querySelector(
      '[data-testid="btn-reintentar"]',
    ) as HTMLButtonElement;
    btn.click();

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('renderiza un enlace cuando se configura enlaceAccion', () => {
    const fixture = TestBed.createComponent(EstadoConsultaComponent);
    fixture.componentRef.setInput('variante', 'no-encontrado');
    fixture.componentRef.setInput('titulo', 'Paralelo no encontrado');
    fixture.componentRef.setInput('textoAccion', 'Volver a Mis paralelos');
    fixture.componentRef.setInput('enlaceAccion', '/paralelos');
    fixture.componentRef.setInput('accionTestId', 'link-volver');
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector(
      'a[data-testid="link-volver"]',
    ) as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.getAttribute('href')).toBe('/paralelos');
  });
});
