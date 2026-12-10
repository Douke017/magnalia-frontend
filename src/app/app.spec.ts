import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';

describe('Application and routing', () => {
  it('creates the root component', () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    });
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('preserves the expected public routes and lazy loading', async () => {
    const paths = routes.map((route) => route.path);
    expect(paths).toEqual(['login', 'paralelos', '', '**']);

    const loginRoutes = await routes[0].loadChildren!();
    expect(loginRoutes).toEqual([{ path: '', loadComponent: expect.any(Function) }]);
    expect(await routes[1].loadComponent!()).toBeTruthy();

    const sectionRoutes = await routes[1].loadChildren!();
    expect(sectionRoutes).toMatchObject(
      [
        '',
        'nuevo',
        ':id/examenes/:examenId/cuadernillos/:cuadernilloId',
        ':id/examenes/:examenId',
        ':id/examenes',
        ':id',
      ].map((path) => ({ path, loadComponent: expect.any(Function) })),
    );
  });
});
