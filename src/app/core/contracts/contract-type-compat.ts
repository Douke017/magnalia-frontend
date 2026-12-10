import type { Observable } from 'rxjs';
import type {
  ApiErrorPayload,
  SubjectSummary,
  SectionSummary,
  SemesterSummary,
} from '../../features/sections/data-access/section-summary.model';
import type { SectionsApiService } from '../../features/sections/data-access/sections-api.service';
import type {
  ApiErrorDto,
  MateriaResumenDto as SubjectSummaryDto,
  ParaleloResumenDto as SectionSummaryDto,
  ParalelosControllerListarMisParalelosResponses as ListMySectionsResponses,
  ParalelosControllerObtenerDetalleParaleloResponses as GetSectionDetailResponses,
  SemestreResumenDto as SemesterSummaryDto,
} from './openapi.generated';

type ExpectExact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : never;

type ObservablePayload<T> = T extends Observable<infer U> ? U : never;

// The six new SectionsApiService operations use generated operation types directly.
// These assertions cover the Phase 0 aliases.
type AssertClientListMatchesContract = ExpectExact<
  ObservablePayload<ReturnType<SectionsApiService['listSections']>>,
  ListMySectionsResponses[200]
>;
type AssertClientDetailMatchesContract = ExpectExact<
  ObservablePayload<ReturnType<SectionsApiService['getSection']>>,
  GetSectionDetailResponses[200]
>;
type AssertSectionSummaryMatchesContract = ExpectExact<
  SectionSummary,
  SectionSummaryDto
>;
type AssertSubjectSummaryMatchesContract = ExpectExact<
  SubjectSummary,
  SubjectSummaryDto
>;
type AssertSemesterSummaryMatchesContract = ExpectExact<
  SemesterSummary,
  SemesterSummaryDto
>;
type AssertApiErrorMatchesContract = ExpectExact<ApiErrorPayload, ApiErrorDto>;

export const CONTRACT_TYPE_COMPAT_CHECKS: readonly [
  AssertClientListMatchesContract,
  AssertClientDetailMatchesContract,
  AssertSectionSummaryMatchesContract,
  AssertSubjectSummaryMatchesContract,
  AssertSemesterSummaryMatchesContract,
  AssertApiErrorMatchesContract,
] = [true, true, true, true, true, true];
