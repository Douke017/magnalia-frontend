import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';

describe('App y configuracion de rutas', () => {
  it('crea el componente raiz correctamente', () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    });
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('conserva las rutas publicas esperadas con carga diferida', () => {
    const paths = routes.map((route) => route.path);
    expect(paths).toEqual(['login', 'paralelos', '', '**']);
    expect(typeof routes[0].loadChildren).toBe('function');
    expect(typeof routes[1].loadComponent).toBe('function');
    expect(typeof routes[1].loadChildren).toBe('function');
  });
});
