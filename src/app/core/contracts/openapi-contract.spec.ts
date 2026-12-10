import openapiContract from '../../../../../backend/contracts/openapi.json';
// @ts-expect-error The verification CLI shares this ES module.
import { validateOpenApiContract } from '../../../../scripts/openapi-contract-rules.js';

describe('OpenAPI contract validation', () => {
  it('accepts the contract published at backend/contracts/openapi.json', () => {
    expect(validateOpenApiContract(openapiContract)).toEqual({ ok: true });
  });

  it('rejects a change of semestre.periodo from string to number', () => {
    const doc = structuredClone(openapiContract) as {
      components: {
        schemas: {
          SemestreResumenDto: {
            properties: { periodo: { type: string } };
          };
        };
      };
    };
    doc.components.schemas.SemestreResumenDto.properties.periodo.type = 'number';

    expect(() => validateOpenApiContract(doc)).toThrow(/periodo.*string/i);
  });

  it('rejects a missing required field', () => {
    const doc = structuredClone(openapiContract) as {
      components: {
        schemas: {
          SemestreResumenDto: { required: string[] };
        };
      };
    };
    doc.components.schemas.SemestreResumenDto.required = [];

    expect(() => validateOpenApiContract(doc)).toThrow(/periodo.*required/i);
  });

  it('rejects a change of ApiErrorDto.statusCode from number to string', () => {
    const doc = structuredClone(openapiContract) as {
      components: {
        schemas: {
          ApiErrorDto: {
            properties: { statusCode: { type: string } };
          };
        };
      };
    };
    doc.components.schemas.ApiErrorDto.properties.statusCode.type = 'string';

    expect(() => validateOpenApiContract(doc)).toThrow(/statusCode/i);
  });

  it('rejects an undocumented JSON body for GET /api/paralelos/{id} [200]', () => {
    const doc = structuredClone(openapiContract) as {
      paths: {
        '/api/paralelos/{id}': {
          get: { responses: { '200': { content?: unknown } } };
        };
      };
    };
    delete doc.paths['/api/paralelos/{id}'].get.responses['200'].content;

    expect(() => validateOpenApiContract(doc)).toThrow(
      /GET \/api\/paralelos\/\{id\} \[200\].*JSON body/i,
    );
  });

  it('rejects nullable materia or nullable fields within it', () => {
    const nullableSubjectDoc = structuredClone(openapiContract) as {
      components: {
        schemas: {
          ParaleloResumenDto: {
            properties: { materia: { nullable?: boolean } };
          };
        };
      };
    };
    nullableSubjectDoc.components.schemas.ParaleloResumenDto.properties.materia.nullable =
      true;

    expect(() => validateOpenApiContract(nullableSubjectDoc)).toThrow(
      /materia.*null/i,
    );

    const nullableNameDoc = structuredClone(openapiContract) as {
      components: {
        schemas: {
          MateriaResumenDto: {
            properties: { nombre: { type: string | string[] } };
          };
        };
      };
    };
    nullableNameDoc.components.schemas.MateriaResumenDto.properties.nombre.type =
      ['string', 'null'];

    expect(() => validateOpenApiContract(nullableNameDoc)).toThrow(
      /nombre.*null/i,
    );
  });

  it('rejects optional security on a protected operation', () => {
    const doc = structuredClone(openapiContract) as {
      paths: {
        '/api/paralelos': {
          post: { security: Array<Record<string, unknown>> };
        };
      };
    };
    doc.paths['/api/paralelos'].post.security.push({});

    expect(() => validateOpenApiContract(doc)).toThrow(
      /POST \/api\/paralelos.*sesion_docente/i,
    );
  });
});
