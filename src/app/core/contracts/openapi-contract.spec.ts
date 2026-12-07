import openapiContract from '../../../../../backend/contracts/openapi.json';
// @ts-expect-error Modulo ES compartido con el script CLI de verificacion
import { validarContratoOpenApi } from '../../../../scripts/openapi-contract-rules.js';

describe('Verificador estricto del contrato OpenAPI', () => {
  it('aprueba el contrato publicado en backend/contracts/openapi.json', () => {
    expect(validarContratoOpenApi(openapiContract)).toEqual({ ok: true });
  });

  it('falla cuando semestre.periodo cambia de string a number', () => {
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

    expect(() => validarContratoOpenApi(doc)).toThrow(/periodo.*string/i);
  });

  it('falla cuando falta un campo obligatorio en required', () => {
    const doc = structuredClone(openapiContract) as {
      components: {
        schemas: {
          SemestreResumenDto: { required: string[] };
        };
      };
    };
    doc.components.schemas.SemestreResumenDto.required = [];

    expect(() => validarContratoOpenApi(doc)).toThrow(/periodo.*required/i);
  });

  it('falla cuando ApiErrorDto.statusCode cambia de number a string', () => {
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

    expect(() => validarContratoOpenApi(doc)).toThrow(/statusCode/i);
  });

  it('falla cuando el 200 de GET /api/paralelos/{id} no documenta cuerpo JSON', () => {
    const doc = structuredClone(openapiContract) as {
      paths: {
        '/api/paralelos/{id}': {
          get: { responses: { '200': { content?: unknown } } };
        };
      };
    };
    delete doc.paths['/api/paralelos/{id}'].get.responses['200'].content;

    expect(() => validarContratoOpenApi(doc)).toThrow(
      /GET \/api\/paralelos\/\{id\} \[200\].*cuerpo JSON/i,
    );
  });

  it('falla cuando materia o sus campos aceptan null (nullable: true o type union)', () => {
    const docNullableMateria = structuredClone(openapiContract) as {
      components: {
        schemas: {
          ParaleloResumenDto: {
            properties: { materia: { nullable?: boolean } };
          };
        };
      };
    };
    docNullableMateria.components.schemas.ParaleloResumenDto.properties.materia.nullable =
      true;

    expect(() => validarContratoOpenApi(docNullableMateria)).toThrow(
      /materia.*null/i,
    );

    const docNullableNombre = structuredClone(openapiContract) as {
      components: {
        schemas: {
          MateriaResumenDto: {
            properties: { nombre: { type: string | string[] } };
          };
        };
      };
    };
    docNullableNombre.components.schemas.MateriaResumenDto.properties.nombre.type =
      ['string', 'null'];

    expect(() => validarContratoOpenApi(docNullableNombre)).toThrow(
      /nombre.*null/i,
    );
  });

  it('rechaza seguridad opcional ({}) en una operacion protegida', () => {
    const doc = structuredClone(openapiContract) as {
      paths: {
        '/api/paralelos': {
          post: { security: Array<Record<string, unknown>> };
        };
      };
    };
    doc.paths['/api/paralelos'].post.security.push({});

    expect(() => validarContratoOpenApi(doc)).toThrow(
      /POST \/api\/paralelos.*sesion_docente/i,
    );
  });
});
