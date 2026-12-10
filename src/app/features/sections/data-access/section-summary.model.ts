import type {
  ApiErrorDto,
  MateriaResumenDto as SubjectSummaryDto,
  ParaleloResumenDto as SectionSummaryDto,
  SemestreResumenDto as SemesterSummaryDto,
} from '../../../core/contracts/openapi.generated';

export type SubjectSummary = SubjectSummaryDto;
export type SemesterSummary = SemesterSummaryDto;
export type SectionSummary = SectionSummaryDto;
export type ApiErrorPayload = ApiErrorDto;
