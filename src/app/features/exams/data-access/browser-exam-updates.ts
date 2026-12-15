import { Observable, repeat } from 'rxjs';
import type {
  EventoCuadernilloExamen,
  EventoReferenciaExamen,
  SeguirExamenFase1Data,
} from '../../../core/contracts/openapi.generated';
import type { ExamScope, ExamUpdate, ExamUpdatesPort } from './reference-iteration.ports';
import { getApiBaseUrl, getBearerSessionToken, resolveApiUrl } from '../../../core/config/api-url';

interface EventStreamContract {
  readonly path: (scope: ExamScope) => string;
  readonly decode: (event: MessageEvent<string>, scope: ExamScope) => ExamUpdate | null;
  readonly eventName?: string;
}

const STREAM_RETRY_DELAY_MS = 3_000;

function parseSseFrames(
  buffer: string,
  expectedEventName: string,
  onEvent: (data: string) => void,
): string {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const remainder = blocks.pop() ?? '';
  for (const block of blocks) {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim();
      } else if (line.startsWith('data:')) {
        const value = line.slice('data:'.length);
        dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
      }
    }
    if (dataLines.length > 0 && eventName === expectedEventName) {
      onEvent(dataLines.join('\n'));
    }
  }
  return remainder;
}

export function createBrowserExamUpdates(contract: EventStreamContract): ExamUpdatesPort {
  return {
    watch: (scope) =>
      new Observable<ExamUpdate>((subscriber) => {
        const path = contract.path(scope);
        const configuredBase = getApiBaseUrl();
        const expectedOrigin = configuredBase
          ? new URL(configuredBase).origin
          : window.location.origin;
        const address = new URL(resolveApiUrl(path), window.location.origin);
        if (address.origin !== expectedOrigin || !address.pathname.startsWith('/api/')) {
          subscriber.error(new Error('The exam event stream must use the configured API origin'));
          return;
        }

        const expectedEventName = contract.eventName ?? 'message';
        const bearerToken = configuredBase ? getBearerSessionToken() : null;

        // Cross-origin deployments send the session token exclusively in the Authorization header
        // via fetch streaming, never in the URL query string.
        if (bearerToken) {
          const controller = new AbortController();
          let active = true;
          void (async () => {
            try {
              const response = await fetch(address.href, {
                method: 'GET',
                credentials: 'include',
                headers: {
                  Accept: 'text/event-stream',
                  Authorization: `Bearer ${bearerToken}`,
                },
                signal: controller.signal,
              });
              if (!active) return;
              if (!response.ok || !response.body) {
                subscriber.complete();
                return;
              }
              subscriber.next({ type: 'reconnected' });
              const reader = response.body.getReader();
              const decoder = new TextDecoder();
              let buffer = '';
              while (active) {
                const { done, value } = await reader.read();
                if (done || !active) break;
                buffer += decoder.decode(value, { stream: true });
                buffer = parseSseFrames(buffer, expectedEventName, (data) => {
                  try {
                    const update = contract.decode(
                      new MessageEvent(expectedEventName, { data }),
                      scope,
                    );
                    if (update) subscriber.next(update);
                  } catch {
                    return;
                  }
                });
              }
              if (active) subscriber.complete();
            } catch {
              if (active) subscriber.complete();
            }
          })();
          return () => {
            active = false;
            controller.abort();
          };
        }

        const stream = new EventSource(address.href, { withCredentials: true });
        stream.addEventListener('open', () => subscriber.next({ type: 'reconnected' }));
        stream.addEventListener('error', () => {
          if (typeof stream.readyState === 'number' && stream.readyState === EventSource.CLOSED) {
            subscriber.complete();
          }
        });
        stream.addEventListener(expectedEventName, (event) => {
          try {
            const update = contract.decode(event as MessageEvent<string>, scope);
            if (update) subscriber.next(update);
          } catch {
            return;
          }
        });
        return () => stream.close();
      }).pipe(repeat({ delay: STREAM_RETRY_DELAY_MS })),
  };
}

const updatesPath: SeguirExamenFase1Data['url'] = '/api/paralelos/{id}/examenes/{examenId}/eventos';
const referenceChanges: readonly EventoReferenciaExamen['cambio'][] = ['estado', 'version'];
const bookletChanges: readonly EventoCuadernilloExamen['cambio'][] = [
  'recepcion',
  'avance',
  'estado',
  'informe',
];

export function createPublishedExamUpdates(): ExamUpdatesPort {
  return createBrowserExamUpdates({
    path: ({ sectionId, examId }) =>
      updatesPath
        .replace('{id}', encodeURIComponent(sectionId))
        .replace('{examenId}', encodeURIComponent(examId)),
    decode: (event, scope) => {
      const payload: unknown = JSON.parse(event.data);
      if (
        !payload ||
        typeof payload !== 'object' ||
        !('examenId' in payload) ||
        payload.examenId !== scope.examId ||
        !('tipo' in payload) ||
        !('cambio' in payload)
      )
        return null;
      if (
        payload.tipo === 'referencia' &&
        referenceChanges.some((change) => change === payload.cambio)
      ) {
        return { type: 'reference' };
      }
      if (
        payload.tipo === 'cuadernillo' &&
        bookletChanges.some((change) => change === payload.cambio) &&
        'cuadernilloId' in payload &&
        typeof payload.cuadernilloId === 'string' &&
        payload.cuadernilloId
      ) {
        return { type: 'booklet', bookletId: payload.cuadernilloId };
      }
      return null;
    },
  });
}
