import type { Observable } from 'rxjs';
import type {
  ApiErrorPayload,
  MateriaResumen,
  ParaleloResumen,
  SemestreResumen,
} from '../../features/paralelos/data-access/paralelo-resumen.model';
import type { ParalelosApiService } from '../../features/paralelos/data-access/paralelos-api.service';
import type {
  ApiErrorDto,
  MateriaResumenDto,
  ParaleloResumenDto,
  ParalelosControllerListarMisParalelosResponses,
  ParalelosControllerObtenerDetalleParaleloResponses,
  SemestreResumenDto,
} from './openapi.generated';

type ExpectExact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : never;

type ObservablePayload<T> = T extends Observable<infer U> ? U : never;

// Las 6 operaciones nuevas de ParalelosApiService usan directamente los tipos de operación
// generados en openapi.generated.ts; estas aserciones cubren los alias de Fase 0.
type AssertClientListMatchesContract = ExpectExact<
  ObservablePayload<ReturnType<ParalelosApiService['listarParalelos']>>,
  ParalelosControllerListarMisParalelosResponses[200]
>;
type AssertClientDetailMatchesContract = ExpectExact<
  ObservablePayload<ReturnType<ParalelosApiService['obtenerParalelo']>>,
  ParalelosControllerObtenerDetalleParaleloResponses[200]
>;
type AssertParaleloResumenMatchesContract = ExpectExact<
  ParaleloResumen,
  ParaleloResumenDto
>;
type AssertMateriaResumenMatchesContract = ExpectExact<
  MateriaResumen,
  MateriaResumenDto
>;
type AssertSemestreResumenMatchesContract = ExpectExact<
  SemestreResumen,
  SemestreResumenDto
>;
type AssertApiErrorMatchesContract = ExpectExact<ApiErrorPayload, ApiErrorDto>;

export const CONTRACT_TYPE_COMPAT_CHECKS: readonly [
  AssertClientListMatchesContract,
  AssertClientDetailMatchesContract,
  AssertParaleloResumenMatchesContract,
  AssertMateriaResumenMatchesContract,
  AssertSemestreResumenMatchesContract,
  AssertApiErrorMatchesContract,
] = [true, true, true, true, true, true];
