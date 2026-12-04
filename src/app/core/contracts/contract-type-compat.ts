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

type ListaConsumidaPorCliente = ObservablePayload<
  ReturnType<ParalelosApiService['listarParalelos']>
>;
type DetalleConsumidoPorCliente = ObservablePayload<
  ReturnType<ParalelosApiService['obtenerParalelo']>
>;

type AssertClientListMatchesContract = ExpectExact<
  ListaConsumidaPorCliente,
  ParalelosControllerListarMisParalelosResponses[200]
>;
type AssertClientDetailMatchesContract = ExpectExact<
  DetalleConsumidoPorCliente,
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
