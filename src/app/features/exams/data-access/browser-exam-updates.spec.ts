import { vi } from 'vitest';
import { createPublishedExamUpdates } from './browser-exam-updates';

describe('createBrowserExamUpdates', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>)['__MAGNALIA_CONFIG__'];
    sessionStorage.removeItem('magnalia.session.bearer');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('uses cookie credentials without URL tokens and reconciles on each open using one connection', () => {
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
    const openedUrl = eventSource.mock.calls[0][0] as string;
    expect(openedUrl).not.toContain('sesion=');
    expect(openedUrl).not.toContain('?');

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
    expect(next).toHaveBeenCalledTimes(4);
    expect(connection.close).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_000);
    expect(eventSource).toHaveBeenCalledTimes(2);
    subscriber.unsubscribe();
    expect(connection.close).toHaveBeenCalledTimes(2);
  });

  it('does not emit reconnected on failed SSE connections and reconciles once a connection opens', () => {
    vi.useFakeTimers();
    const connections: Array<EventTarget & { close: ReturnType<typeof vi.fn>; readyState: number }> =
      [];
    const eventSource = Object.assign(
      vi.fn().mockImplementation(function () {
        const instance = Object.assign(new EventTarget(), { close: vi.fn(), readyState: 0 });
        connections.push(instance);
        return instance;
      }),
      { CLOSED: 2 },
    );
    vi.stubGlobal('EventSource', eventSource);

    const port = createPublishedExamUpdates();
    const next = vi.fn();
    const subscriber = port.watch({ sectionId: 'section', examId: 'exam' }).subscribe(next);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = connections[attempt];
      current.readyState = 2;
      current.dispatchEvent(new Event('error'));
      vi.advanceTimersByTime(3_000);
    }

    expect(eventSource).toHaveBeenCalledTimes(4);
    expect(next).not.toHaveBeenCalled();

    connections[3].dispatchEvent(new Event('open'));
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith({ type: 'reconnected' });

    subscriber.unsubscribe();
    expect(connections[3].close).toHaveBeenCalledTimes(1);
  });

  it('uses fetch with Authorization Bearer header cross-origin and never places tokens in the URL', async () => {
    (globalThis as Record<string, unknown>)['__MAGNALIA_CONFIG__'] = {
      apiBaseUrl: 'https://api.example.com',
    };
    sessionStorage.setItem('magnalia.session.bearer', 'token-secreto-prueba');

    const encoder = new TextEncoder();
    const chunks = [
      encoder.encode(': connected\n\n'),
      encoder.encode(
        'data: {"tipo":"referencia","examenId":"exam","cambio":"version"}\n\n' +
          'data: {"tipo":"cuadernillo","examenId":"exam","cuadernilloId":"b1","cambio":"informe"}\n\n',
      ),
    ];
    let index = 0;
    const body = {
      getReader: () => ({
        read: async () =>
          index < chunks.length
            ? { done: false, value: chunks[index++] }
            : { done: true, value: undefined },
      }),
    };
    let capturedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return Promise.resolve({ ok: true, body });
    });
    vi.stubGlobal('fetch', fetchMock);

    const port = createPublishedExamUpdates();
    const received: unknown[] = [];
    const subscriber = port
      .watch({ sectionId: 'section', examId: 'exam' })
      .subscribe((event) => received.push(event));

    await vi.waitFor(() => {
      expect(received).toHaveLength(3);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('https://api.example.com/api/paralelos/section/examenes/exam/eventos');
    expect(calledUrl).not.toContain('sesion=');
    expect(calledUrl).not.toContain('?');
    expect(calledInit.credentials).toBe('include');
    expect(calledInit.headers).toMatchObject({
      Accept: 'text/event-stream',
      Authorization: 'Bearer token-secreto-prueba',
    });
    expect(received).toEqual([
      { type: 'reconnected' },
      { type: 'reference' },
      { type: 'booklet', bookletId: 'b1' },
    ]);

    subscriber.unsubscribe();
    expect(capturedSignal?.aborted).toBe(true);
    sessionStorage.removeItem('magnalia.session.bearer');
  });

  it('emits unauthorized without repeating on HTTP 401 and emits reconcile without repeating on HTTP 404 in fetch mode', async () => {
    vi.useFakeTimers();
    (globalThis as Record<string, unknown>)['__MAGNALIA_CONFIG__'] = {
      apiBaseUrl: 'https://api.example.com',
    };
    sessionStorage.setItem('magnalia.session.bearer', 'token-expirado');

    const fetch401 = vi.fn().mockResolvedValue({ ok: false, status: 401, body: null });
    vi.stubGlobal('fetch', fetch401);

    const port = createPublishedExamUpdates();
    const unauthorizedEvents: unknown[] = [];
    let completed401 = false;
    port.watch({ sectionId: 'section', examId: 'exam' }).subscribe({
      next: (ev) => unauthorizedEvents.push(ev),
      complete: () => {
        completed401 = true;
      },
    });

    await vi.waitFor(() => {
      expect(completed401).toBe(true);
    });
    expect(unauthorizedEvents).toEqual([{ type: 'unauthorized' }]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch401).toHaveBeenCalledTimes(1);

    const fetch404 = vi.fn().mockResolvedValue({ ok: false, status: 404, body: null });
    vi.stubGlobal('fetch', fetch404);
    const reconcileEvents: unknown[] = [];
    let completed404 = false;
    port.watch({ sectionId: 'section', examId: 'exam' }).subscribe({
      next: (ev) => reconcileEvents.push(ev),
      complete: () => {
        completed404 = true;
      },
    });

    await vi.waitFor(() => {
      expect(completed404).toBe(true);
    });
    expect(reconcileEvents).toEqual([{ type: 'reconcile' }]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch404).toHaveBeenCalledTimes(1);
  });
});
