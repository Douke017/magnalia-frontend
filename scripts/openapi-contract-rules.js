function isNullableSchema(schema) {
  if (!schema || typeof schema !== 'object') {
    return false;
  }
  if (schema.nullable === true) {
    return true;
  }
  if (Array.isArray(schema.type) && schema.type.includes('null')) {
    return true;
  }
  if (schema.type === 'null') {
    return true;
  }
  for (const compositeKey of ['anyOf', 'oneOf']) {
    if (
      Array.isArray(schema[compositeKey]) &&
      schema[compositeKey].some((branch) => isNullableSchema(branch))
    ) {
      return true;
    }
  }
  return false;
}

function resolveSchema(doc, schema, inheritedNullable = false) {
  if (!schema || typeof schema !== 'object') {
    return schema;
  }
  const nullable = inheritedNullable || isNullableSchema(schema);

  if (typeof schema.$ref === 'string' && schema.$ref.startsWith('#/')) {
    const parts = schema.$ref.slice(2).split('/');
    let current = doc;
    for (const part of parts) {
      current = current?.[part];
    }
    return resolveSchema(doc, current, nullable);
  }
  if (Array.isArray(schema.allOf) && schema.allOf.length === 1) {
    return resolveSchema(doc, schema.allOf[0], nullable);
  }
  if (nullable && schema.nullable !== true) {
    return { ...schema, nullable: true };
  }
  return schema;
}

function assertNonNullable(schema, contexto, errors) {
  if (isNullableSchema(schema)) {
    errors.push(`${contexto}: no puede aceptar null (nullable)`);
  }
}

function assertObjectWithFields(doc, rawSchema, contexto, expectedFields, errors) {
  const schema = resolveSchema(doc, rawSchema);
  if (!schema || schema.type !== 'object' || !schema.properties) {
    errors.push(`${contexto}: se esperaba un esquema de tipo 'object' con propiedades`);
    return null;
  }
  assertNonNullable(schema, contexto, errors);

  const required = Array.isArray(schema.required) ? schema.required : [];

  for (const [fieldName, rule] of Object.entries(expectedFields)) {
    if (rule.required !== false && !required.includes(fieldName)) {
      errors.push(`${contexto}: el campo '${fieldName}' debe ser obligatorio en 'required'`);
    }

    const rawProp = schema.properties[fieldName];
    const prop = resolveSchema(doc, rawProp);
    if (!prop) {
      errors.push(`${contexto}: falta la propiedad '${fieldName}'`);
      continue;
    }

    assertNonNullable(rawProp, `${contexto}.${fieldName}`, errors);
    if (prop !== rawProp && isNullableSchema(prop) && !isNullableSchema(rawProp)) {
      errors.push(`${contexto}.${fieldName}: no puede aceptar null (nullable)`);
    }

    if (Array.isArray(rule.types)) {
      if (!rule.types.includes(prop.type)) {
        errors.push(
          `${contexto}.${fieldName}: tipo inválido '${String(prop.type)}', se esperaba ${rule.types.join(' o ')}`,
        );
      }
    } else if (rule.type && prop.type !== rule.type) {
      errors.push(
        `${contexto}.${fieldName}: tipo inválido '${String(prop.type)}', se esperaba '${rule.type}'`,
      );
    }

    if (rule.format && prop.format !== rule.format) {
      errors.push(
        `${contexto}.${fieldName}: formato inválido '${String(prop.format)}', se esperaba '${rule.format}'`,
      );
    }
  }

  return schema;
}

function assertParaleloResumenSchema(doc, rawSchema, contexto, errors) {
  const schema = assertObjectWithFields(
    doc,
    rawSchema,
    contexto,
    {
      id: { type: 'string', format: 'uuid' },
      designacion: { type: 'string' },
      materia: { type: 'object' },
      semestre: { type: 'object' },
    },
    errors,
  );

  if (!schema) {
    return;
  }

  assertObjectWithFields(
    doc,
    schema.properties.materia,
    `${contexto}.materia`,
    {
      codigo: { type: 'string' },
      nombre: { type: 'string' },
    },
    errors,
  );

  assertObjectWithFields(
    doc,
    schema.properties.semestre,
    `${contexto}.semestre`,
    {
      periodo: { type: 'string' },
    },
    errors,
  );
}

function assertApiErrorSchema(doc, rawSchema, contexto, errors) {
  if (!rawSchema) {
    errors.push(`${contexto}: falta el cuerpo JSON del esquema ApiErrorDto`);
    return;
  }
  assertObjectWithFields(
    doc,
    rawSchema,
    contexto,
    {
      statusCode: { types: ['number', 'integer'] },
      message: { type: 'string' },
    },
    errors,
  );
}

function hasCookieSecurity(operation) {
  return (
    Array.isArray(operation?.security) &&
    operation.security.length > 0 &&
    operation.security.every(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        Object.prototype.hasOwnProperty.call(entry, 'sesion_docente'),
    )
  );
}

export function validarContratoOpenApi(doc) {
  const errors = [];
  const paths = doc?.paths ?? {};

  const requiredOperations = [
    {
      method: 'get',
      route: '/api/auth/google',
      statuses: ['302'],
      requiresAuth: false,
      errorStatuses: [],
    },
    {
      method: 'get',
      route: '/api/auth/google/callback',
      statuses: ['302', '401', '403'],
      requiresAuth: false,
      errorStatuses: ['401', '403'],
    },
    {
      method: 'post',
      route: '/api/auth/logout',
      statuses: ['204', '401'],
      requiresAuth: true,
      errorStatuses: ['401'],
    },
    {
      method: 'get',
      route: '/api/paralelos',
      statuses: ['200', '401'],
      requiresAuth: true,
      errorStatuses: ['401'],
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}',
      statuses: ['200', '400', '401', '404'],
      requiresAuth: true,
      errorStatuses: ['400', '401', '404'],
    },
  ];

  for (const spec of requiredOperations) {
    const op = paths[spec.route]?.[spec.method];
    const label = `${spec.method.toUpperCase()} ${spec.route}`;
    if (!op) {
      errors.push(`Falta la operación ${label} en OpenAPI`);
      continue;
    }

    if (spec.requiresAuth && !hasCookieSecurity(op)) {
      errors.push(`${label}: debe declarar seguridad por cookie 'sesion_docente'`);
    }

    const responses = op.responses ?? {};
    for (const status of spec.statuses) {
      if (!responses[status]) {
        errors.push(`${label}: falta la respuesta HTTP ${status}`);
      }
    }

    for (const errorStatus of spec.errorStatuses) {
      const errorSchema =
        responses[errorStatus]?.content?.['application/json']?.schema;
      assertApiErrorSchema(doc, errorSchema, `${label} [${errorStatus}]`, errors);
    }
  }

  const detalleOp = paths['/api/paralelos/{id}']?.get;
  if (detalleOp) {
    const idParam = (detalleOp.parameters ?? []).find(
      (param) => param?.name === 'id' && param?.in === 'path',
    );
    if (!idParam || idParam.required !== true) {
      errors.push(
        "GET /api/paralelos/{id}: falta parámetro path obligatorio 'id'",
      );
    } else {
      const idSchema = resolveSchema(doc, idParam.schema);
      assertNonNullable(idSchema, "GET /api/paralelos/{id}.param.id", errors);
      if (idSchema?.type !== 'string' || idSchema?.format !== 'uuid') {
        errors.push(
          "GET /api/paralelos/{id}: el parámetro 'id' debe ser string con formato uuid",
        );
      }
    }
  }

  const listResponseSchema = resolveSchema(
    doc,
    paths['/api/paralelos']?.get?.responses?.['200']?.content?.[
      'application/json'
    ]?.schema,
  );
  if (!listResponseSchema || listResponseSchema.type !== 'array' || !listResponseSchema.items) {
    errors.push('GET /api/paralelos [200]: debe devolver un arreglo JSON de ParaleloResumen');
  } else {
    assertNonNullable(listResponseSchema, 'GET /api/paralelos [200]', errors);
    assertParaleloResumenSchema(
      doc,
      listResponseSchema.items,
      'GET /api/paralelos [200][]',
      errors,
    );
  }

  const detailResponseSchema =
    paths['/api/paralelos/{id}']?.get?.responses?.['200']?.content?.[
      'application/json'
    ]?.schema;
  if (!detailResponseSchema) {
    errors.push('GET /api/paralelos/{id} [200]: falta el cuerpo JSON de ParaleloResumen');
  } else {
    assertParaleloResumenSchema(
      doc,
      detailResponseSchema,
      'GET /api/paralelos/{id} [200]',
      errors,
    );
  }

  const securityScheme = doc?.components?.securitySchemes?.sesion_docente;
  if (
    !securityScheme ||
    securityScheme.type !== 'apiKey' ||
    securityScheme.in !== 'cookie' ||
    securityScheme.name !== 'sesion_docente'
  ) {
    errors.push('Falta el esquema de seguridad por cookie sesion_docente en OpenAPI');
  }

  assertApiErrorSchema(
    doc,
    doc?.components?.schemas?.ApiErrorDto,
    'components.schemas.ApiErrorDto',
    errors,
  );

  // Operaciones de Fase 1 · Base académica, nómina, exámenes, cuadernillos e informe:
  // Los tipos de cuerpo/respuesta se validan vía openapi.generated.ts + tsc;
  // aquí se comprueba lo que TypeScript pierde: presencia, cookie, códigos HTTP,
  // cabeceras de respuesta/petición y restricciones cerradas de validación.
  const fase1Operations = [
    {
      method: 'get',
      route: '/api/semestres',
      statuses: ['200', '401'],
    },
    {
      method: 'post',
      route: '/api/paralelos',
      statuses: ['201', '400', '401', '404', '409'],
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}/elementos',
      statuses: ['200', '400', '401', '404'],
    },
    {
      method: 'post',
      route: '/api/paralelos/{id}/elementos',
      statuses: ['201', '400', '401', '404', '409'],
    },
    {
      method: 'delete',
      route: '/api/paralelos/{id}/elementos/{elementoId}',
      statuses: ['204', '400', '401', '404', '409'],
      noBodyStatuses: ['204'],
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}/nomina',
      statuses: ['200', '400', '401', '404'],
    },
    {
      method: 'post',
      route: '/api/paralelos/{id}/nomina/importaciones',
      statuses: ['200', '400', '401', '404', '413', '415', '422'],
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}/examenes',
      statuses: ['200', '400', '401', '404'],
    },
    {
      method: 'post',
      route: '/api/paralelos/{id}/examenes',
      statuses: ['202', '400', '401', '404', '409', '413', '415', '503'],
      requiredHeaderParams: [{ name: 'Idempotency-Key', format: 'uuid' }],
      requiredResponseHeaders: { 202: ['Location'] },
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}/examenes/{examenId}',
      statuses: ['200', '400', '401', '404'],
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}/examenes/{examenId}/enunciado',
      statuses: ['200', '400', '401', '404', '503'],
      binaryStatuses: {
        200: ['application/pdf', 'image/jpeg', 'image/png'],
      },
      requiredResponseHeaders: {
        200: ['Content-Disposition', 'Cache-Control', 'X-Content-Type-Options'],
      },
    },
    {
      method: 'post',
      route: '/api/paralelos/{id}/examenes/{examenId}/reintentos',
      statuses: ['202', '400', '401', '404', '409', '503'],
      requiredResponseHeaders: { 202: ['Location'] },
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}/examenes/{examenId}/cuadernillos',
      statuses: ['200', '400', '401', '404'],
    },
    {
      method: 'post',
      route: '/api/paralelos/{id}/examenes/{examenId}/cuadernillos',
      statuses: ['202', '400', '401', '404', '409', '413', '415', '503'],
      requiredHeaderParams: [{ name: 'Idempotency-Key', format: 'uuid' }],
      requiredResponseHeaders: { 202: ['Location'] },
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}/examenes/{examenId}/cuadernillos/{cuadernilloId}',
      statuses: ['200', '400', '401', '404'],
    },
    {
      method: 'get',
      route:
        '/api/paralelos/{id}/examenes/{examenId}/cuadernillos/{cuadernilloId}/paginas/{numero}',
      statuses: ['200', '400', '401', '404', '503'],
      binaryStatuses: {
        200: ['image/jpeg', 'image/png'],
      },
      requiredResponseHeaders: {
        200: ['Cache-Control', 'X-Content-Type-Options'],
      },
    },
    {
      method: 'post',
      route:
        '/api/paralelos/{id}/examenes/{examenId}/cuadernillos/{cuadernilloId}/reintentos',
      statuses: ['202', '400', '401', '404', '409', '503'],
      requiredResponseHeaders: { 202: ['Location'] },
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}/examenes/{examenId}/cuadernillos/{cuadernilloId}/informe',
      operationId: 'descargarInformeFase1',
      uuidParams: ['id', 'examenId', 'cuadernilloId'],
      statuses: ['200', '400', '401', '404', '409', '503'],
      binaryStatuses: { 200: ['application/pdf'] },
      requiredResponseHeaders: {
        200: ['Content-Disposition', 'Cache-Control', 'X-Content-Type-Options'],
      },
      responseHeaderExamples: {
        'Content-Disposition': /^attachment;\s*filename="[^"/\\]+\.pdf"$/i,
        'Cache-Control': /^no-store$/,
        'X-Content-Type-Options': /^nosniff$/,
      },
      errorSchema: '#/components/schemas/ErrorFase1',
    },
  ];

  for (const spec of fase1Operations) {
    const op = paths[spec.route]?.[spec.method];
    const label = `${spec.method.toUpperCase()} ${spec.route}`;
    if (!op) {
      errors.push(`Falta la operación ${label} en OpenAPI`);
      continue;
    }

    if (!hasCookieSecurity(op)) {
      errors.push(`${label}: debe declarar seguridad por cookie 'sesion_docente'`);
    }
    if (spec.operationId && op.operationId !== spec.operationId) {
      errors.push(`${label}: debe declarar operationId '${spec.operationId}'`);
    }

    for (const name of spec.uuidParams ?? []) {
      const param = (op.parameters ?? []).find(
        (entry) => entry?.in === 'path' && entry.name === name,
      );
      const schema = resolveSchema(doc, param?.schema);
      if (param?.required !== true || schema?.type !== 'string' || schema.format !== 'uuid') {
        errors.push(`${label}: el parámetro '${name}' debe ser un UUID obligatorio`);
      }
    }

    for (const headerSpec of spec.requiredHeaderParams ?? []) {
      const headerParam = (op.parameters ?? []).find(
        (param) =>
          param?.in === 'header' &&
          typeof param?.name === 'string' &&
          param.name.toLowerCase() === headerSpec.name.toLowerCase(),
      );
      if (!headerParam || headerParam.required !== true) {
        errors.push(
          `${label}: falta la cabecera obligatoria '${headerSpec.name}'`,
        );
      } else if (
        headerSpec.format &&
        resolveSchema(doc, headerParam.schema)?.format !== headerSpec.format
      ) {
        errors.push(
          `${label}: la cabecera '${headerSpec.name}' debe tener formato '${headerSpec.format}'`,
        );
      }
    }

    const noBody = new Set(spec.noBodyStatuses ?? []);
    const responses = op.responses ?? {};
    for (const status of spec.statuses) {
      const response = responses[status];
      if (!response) {
        errors.push(`${label}: falta la respuesta HTTP ${status}`);
        continue;
      }

      const requiredHeaders = spec.requiredResponseHeaders?.[status] ?? [];
      const responseHeaders = response.headers ?? {};
      for (const reqHeader of requiredHeaders) {
        const header = Object.entries(responseHeaders).find(
          ([name]) => name.toLowerCase() === reqHeader.toLowerCase(),
        )?.[1];
        if (!header) {
          errors.push(`${label} [${status}]: falta la cabecera de respuesta '${reqHeader}'`);
          continue;
        }
        const examplePattern = spec.responseHeaderExamples?.[reqHeader];
        if (examplePattern) {
          const schema = resolveSchema(doc, header.schema);
          const example = header.example ?? schema?.example;
          if (
            schema?.type !== 'string' ||
            typeof example !== 'string' ||
            !examplePattern.test(example)
          ) {
            errors.push(
              `${label} [${status}]: esquema o ejemplo incorrecto en la cabecera '${reqHeader}'`,
            );
          }
        }
      }

      if (noBody.has(status)) {
        continue;
      }

      const binaryMimes = spec.binaryStatuses?.[status];
      if (binaryMimes) {
        const content = response.content ?? {};
        for (const mime of binaryMimes) {
          const schema = resolveSchema(doc, content[mime]?.schema);
          if (schema?.type !== 'string' || schema.format !== 'binary') {
            errors.push(`${label} [${status}]: falta el esquema binario para '${mime}'`);
          }
        }
        continue;
      }

      const jsonSchema = response.content?.['application/json']?.schema;
      if (!jsonSchema) {
        errors.push(`${label} [${status}]: falta el cuerpo JSON de la respuesta`);
      } else if (spec.errorSchema && jsonSchema.$ref !== spec.errorSchema) {
        errors.push(`${label} [${status}]: debe responder con ${spec.errorSchema}`);
      }
    }
  }

  const altaMateriaSchema = resolveSchema(
    doc,
    doc?.components?.schemas?.AltaMateriaParaleloDto,
  );
  const codigoProp = resolveSchema(doc, altaMateriaSchema?.properties?.codigo);
  if (
    codigoProp?.pattern !== '^[A-Z]{3}-\\d{3}$' ||
    codigoProp?.minLength !== 7 ||
    codigoProp?.maxLength !== 7
  ) {
    errors.push(
      "components.schemas.AltaMateriaParaleloDto.codigo: debe exigir pattern '^[A-Z]{3}-\\\\d{3}$' con longitud exacta 7",
    );
  }
  const nombreMateriaProp = resolveSchema(
    doc,
    altaMateriaSchema?.properties?.nombre,
  );
  if (nombreMateriaProp?.maxLength !== 200) {
    errors.push(
      'components.schemas.AltaMateriaParaleloDto.nombre: debe exigir maxLength 200',
    );
  }

  const altaParaleloSchema = resolveSchema(
    doc,
    doc?.components?.schemas?.AltaParalelo,
  );
  const designacionProp = resolveSchema(
    doc,
    altaParaleloSchema?.properties?.designacion,
  );
  if (
    designacionProp?.pattern !== '^Paralelo [1-7]$' ||
    designacionProp?.minLength !== 10 ||
    designacionProp?.maxLength !== 10
  ) {
    errors.push(
      "components.schemas.AltaParalelo.designacion: debe exigir pattern '^Paralelo [1-7]$' con longitud exacta 10",
    );
  }

  assertObjectWithFields(
    doc,
    doc?.components?.schemas?.SemestreFase1,
    'components.schemas.SemestreFase1',
    {
      id: { type: 'string', format: 'uuid' },
      periodo: { type: 'string' },
      vigente: { type: 'boolean' },
    },
    errors,
  );

  const cargaCuadernilloSchema = assertObjectWithFields(
    doc,
    doc?.components?.schemas?.CargaCuadernillo,
    'components.schemas.CargaCuadernillo',
    {
      inscripcionId: { type: 'string', format: 'uuid' },
      paginas: { type: 'array' },
    },
    errors,
  );
  const paginasProp = resolveSchema(
    doc,
    cargaCuadernilloSchema?.properties?.paginas,
  );
  if (paginasProp?.minItems !== 1 || paginasProp?.maxItems !== 10) {
    errors.push(
      'components.schemas.CargaCuadernillo.paginas: debe exigir minItems 1 y maxItems 10',
    );
  }

  const uniqueErrors = Array.from(new Set(errors));
  if (uniqueErrors.length > 0) {
    throw new Error(uniqueErrors.join('\n'));
  }

  return { ok: true };
}
