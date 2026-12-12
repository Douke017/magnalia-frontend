import { vi } from 'vitest';
import { createPublishedExamUpdates } from './browser-exam-updates';

describe('createBrowserExamUpdates', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('uses credentials and reconciles on each open using one connection', () => {
    vi.useFakeTimers();
    const connection = Object.assign(new EventTarget(), { close: vi.fn(), readyState: 0 });
    const eventSource = Object.assign(
      vi.fn().mockImplementation(function () {
        return connection;
      }),
      { CLOSED: 2 },
    );
    vi.stubGlobal('EventSource', eventSource);
    const port = createPublishedExamUpdates();
    const next = vi.fn();
    const subscriber = port.watch({ sectionId: 'section', examId: 'exam' }).subscribe(next);
    expect(eventSource).toHaveBeenCalledExactlyOnceWith(
      location.origin + '/api/paralelos/section/examenes/exam/eventos',
      {
        withCredentials: true,
      },
    );
    connection.dispatchEvent(new Event('open'));
    const booklet = { tipo: 'cuadernillo', cuadernilloId: 'booklet', cambio: 'informe' };
    const publish = (data: object) =>
      connection.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }));
    publish({ ...booklet, examenId: 'another-exam' });
    publish({ ...booklet, examenId: 'exam', cambio: 'unknown' });
    publish({ ...booklet, examenId: 'exam' });
    publish({ tipo: 'referencia', examenId: 'exam', cambio: 'version' });
    connection.dispatchEvent(new MessageEvent('message', { data: 'invalid JSON' }));
    connection.dispatchEvent(new Event('error'));
    connection.dispatchEvent(new Event('open'));
    expect(next.mock.calls.map(([event]) => event)).toEqual([
      { type: 'reconnected' },
      { type: 'booklet', bookletId: 'booklet' },
      { type: 'reference' },
      { type: 'reconnected' },
    ]);
    expect(eventSource).toHaveBeenCalledTimes(1);
    connection.readyState = 2;
    connection.dispatchEvent(new Event('error'));
    expect(next).toHaveBeenLastCalledWith({ type: 'reconnected' });
    expect(connection.close).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_000);
    expect(eventSource).toHaveBeenCalledTimes(2);
    subscriber.unsubscribe();
    expect(connection.close).toHaveBeenCalledTimes(2);
  });
});
