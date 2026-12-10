import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { QueryStateComponent } from './query-state.component';

describe('QueryStateComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [QueryStateComponent],
      providers: [provideRouter([])],
    });
  });

  it('announces loading with role status independently of HTTP', () => {
    const fixture = TestBed.createComponent(QueryStateComponent);
    fixture.componentRef.setInput('variant', 'loading');
    fixture.componentRef.setInput('title', 'Cargando paralelos…');
    fixture.componentRef.setInput('headingLevel', 'p');
    fixture.componentRef.setInput('testId', 'state-loading');
    fixture.detectChanges();

    const section = fixture.nativeElement.querySelector(
      '[data-testid="state-loading"]',
    ) as HTMLElement;
    expect(section).toBeTruthy();
    expect(section.getAttribute('role')).toBe('status');
    expect(section.getAttribute('aria-live')).toBe('polite');
    expect(section.getAttribute('aria-busy')).toBe('true');
    expect(section.textContent).toContain('Cargando paralelos…');
  });

  it('announces errors with role alert and emits an action on button click', () => {
    const fixture = TestBed.createComponent(QueryStateComponent);
    const spy = vi.fn();
    fixture.componentRef.setInput('variant', 'error');
    fixture.componentRef.setInput('title', 'No se pudieron cargar los paralelos');
    fixture.componentRef.setInput('message', 'Intenta nuevamente.');
    fixture.componentRef.setInput('actionText', 'Retry');
    fixture.componentRef.setInput('actionTestId', 'btn-retry');
    fixture.componentInstance.action.subscribe(spy);
    fixture.detectChanges();

    const section = fixture.nativeElement.querySelector('section') as HTMLElement;
    expect(section.getAttribute('role')).toBe('alert');
    expect(section.getAttribute('aria-live')).toBe('assertive');

    const btn = fixture.nativeElement.querySelector(
      '[data-testid="btn-retry"]',
    ) as HTMLButtonElement;
    btn.click();

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('renders a link when an action link is configured', () => {
    const fixture = TestBed.createComponent(QueryStateComponent);
    fixture.componentRef.setInput('variant', 'not-found');
    fixture.componentRef.setInput('title', 'Paralelo no encontrado');
    fixture.componentRef.setInput('actionText', 'Volver a Mis paralelos');
    fixture.componentRef.setInput('actionLink', '/paralelos');
    fixture.componentRef.setInput('actionTestId', 'link-back');
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector(
      'a[data-testid="link-back"]',
    ) as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.getAttribute('href')).toBe('/paralelos');
  });
});
