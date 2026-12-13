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
        const bearerToken = configuredBase ? getBearerSessionToken() : null;
        if (bearerToken) {
          address.searchParams.set('sesion', bearerToken);
        }
        const stream = new EventSource(address.href, { withCredentials: true });
        stream.addEventListener('open', () => subscriber.next({ type: 'reconnected' }));
        stream.addEventListener('error', () => {
          if (typeof stream.readyState === 'number' && stream.readyState === EventSource.CLOSED) {
            // EventSource does not expose the HTTP response. Reconcile through the authenticated GET.
            subscriber.next({ type: 'reconnected' });
            subscriber.complete();
          }
        });
        stream.addEventListener(contract.eventName ?? 'message', (event) => {
          try {
            const update = contract.decode(event as MessageEvent<string>, scope);
            if (update) subscriber.next(update);
          } catch {
            // Ignore events that do not match the published schema.
          }
        });
        // EventSource reconnects automatically and emits open again on success.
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
