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

function assertNonNullable(schema, context, errors) {
  if (isNullableSchema(schema)) {
    errors.push(`${context}: must be non-nullable`);
  }
}

function assertObjectWithFields(doc, rawSchema, context, expectedFields, errors) {
  const schema = resolveSchema(doc, rawSchema);
  if (!schema || schema.type !== 'object' || !schema.properties) {
    errors.push(`${context}: expected an object schema with properties`);
    return null;
  }
  assertNonNullable(schema, context, errors);

  const required = Array.isArray(schema.required) ? schema.required : [];

  for (const [fieldName, rule] of Object.entries(expectedFields)) {
    if (rule.required !== false && !required.includes(fieldName)) {
      errors.push(`${context}: the field '${fieldName}' must appear in 'required'`);
    }

    const rawProp = schema.properties[fieldName];
    const prop = resolveSchema(doc, rawProp);
    if (!prop) {
      errors.push(`${context}: missing property '${fieldName}'`);
      continue;
    }

    assertNonNullable(rawProp, `${context}.${fieldName}`, errors);
    if (prop !== rawProp && isNullableSchema(prop) && !isNullableSchema(rawProp)) {
      errors.push(`${context}.${fieldName}: must be non-nullable`);
    }

    if (Array.isArray(rule.types)) {
      if (!rule.types.includes(prop.type)) {
        errors.push(
          `${context}.${fieldName}: invalid type '${String(prop.type)}', expected ${rule.types.join(' or ')}`,
        );
      }
    } else if (rule.type && prop.type !== rule.type) {
      errors.push(
        `${context}.${fieldName}: invalid type '${String(prop.type)}', expected '${rule.type}'`,
      );
    }

    if (rule.format && prop.format !== rule.format) {
      errors.push(
        `${context}.${fieldName}: invalid format '${String(prop.format)}', expected '${rule.format}'`,
      );
    }
  }

  return schema;
}

function assertSectionSummarySchema(doc, rawSchema, context, errors) {
  const schema = assertObjectWithFields(
    doc,
    rawSchema,
    context,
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
    `${context}.materia`,
    {
      codigo: { type: 'string' },
      nombre: { type: 'string' },
    },
    errors,
  );

  assertObjectWithFields(
    doc,
    schema.properties.semestre,
    `${context}.semestre`,
    {
      periodo: { type: 'string' },
    },
    errors,
  );
}

function assertApiErrorSchema(doc, rawSchema, context, errors) {
  if (!rawSchema) {
    errors.push(`${context}: missing JSON body for ApiErrorDto`);
    return;
  }
  assertObjectWithFields(
    doc,
    rawSchema,
    context,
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
    operation.security.some(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        Object.prototype.hasOwnProperty.call(entry, 'sesion_docente'),
    ) &&
    operation.security.every(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        (Object.prototype.hasOwnProperty.call(entry, 'sesion_docente') ||
          Object.prototype.hasOwnProperty.call(entry, 'sesion_docente_bearer')),
    )
  );
}

export function validateOpenApiContract(doc) {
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
      errors.push(`Missing operation ${label} in OpenAPI`);
      continue;
    }

    if (spec.requiresAuth && !hasCookieSecurity(op)) {
      errors.push(`${label}: must declare security using cookie 'sesion_docente'`);
    }

    const responses = op.responses ?? {};
    for (const status of spec.statuses) {
      if (!responses[status]) {
        errors.push(`${label}: missing HTTP response ${status}`);
      }
    }

    for (const errorStatus of spec.errorStatuses) {
      const errorSchema =
        responses[errorStatus]?.content?.['application/json']?.schema;
      assertApiErrorSchema(doc, errorSchema, `${label} [${errorStatus}]`, errors);
    }
  }

  const detailOp = paths['/api/paralelos/{id}']?.get;
  if (detailOp) {
    const idParam = (detailOp.parameters ?? []).find(
      (param) => param?.name === 'id' && param?.in === 'path',
    );
    if (!idParam || idParam.required !== true) {
      errors.push(
        "GET /api/paralelos/{id}: missing required path parameter 'id'",
      );
    } else {
      const idSchema = resolveSchema(doc, idParam.schema);
      assertNonNullable(idSchema, "GET /api/paralelos/{id}.param.id", errors);
      if (idSchema?.type !== 'string' || idSchema?.format !== 'uuid') {
        errors.push(
          "GET /api/paralelos/{id}: the 'id' parameter must be a UUID string",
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
    errors.push('GET /api/paralelos [200]: must return a JSON array of ParaleloResumen');
  } else {
    assertNonNullable(listResponseSchema, 'GET /api/paralelos [200]', errors);
    assertSectionSummarySchema(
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
    errors.push('GET /api/paralelos/{id} [200]: missing JSON body for ParaleloResumen');
  } else {
    assertSectionSummarySchema(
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
    errors.push('Missing security scheme for the sesion_docente cookie in OpenAPI');
  }

  assertApiErrorSchema(
    doc,
    doc?.components?.schemas?.ApiErrorDto,
    'components.schemas.ApiErrorDto',
    errors,
  );

  // Phase 1 operations cover academic setup, rosters, exams, booklets and reports.
  // TypeScript checks request and response types against openapi.generated.ts.
  // These rules check operation presence, cookie security and HTTP status codes,
  // as well as request and response headers and schema constraints.
  const phase1Operations = [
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
      method: 'post',
      route: '/api/paralelos/{id}/examenes/{examenId}/referencia/confirmaciones',
      operationId: 'confirmarReferenciaFase1',
      uuidParams: ['id', 'examenId'],
      statuses: ['201', '400', '401', '404', '409', '413', '503'],
      requiredHeaderParams: [{ name: 'Idempotency-Key', format: 'uuid' }],
      requiredResponseHeaders: { 201: ['Location'] },
      requestSchema: '#/components/schemas/ConfirmacionReferencia',
      jsonSchemas: {
        201: '#/components/schemas/DetalleExamenFase1',
        400: '#/components/schemas/ErrorValidacionReferencia',
        409: '#/components/schemas/ConflictoConfirmacionReferencia',
      },
      errorSchema: '#/components/schemas/ErrorFase1',
    },
    {
      method: 'get',
      route: '/api/paralelos/{id}/examenes/{examenId}/eventos',
      operationId: 'seguirExamenFase1',
      uuidParams: ['id', 'examenId'],
      statuses: ['200', '400', '401', '404'],
      eventSchemas: [
        '#/components/schemas/EventoReferenciaExamen',
        '#/components/schemas/EventoCuadernilloExamen',
      ],
      errorSchema: '#/components/schemas/ErrorFase1',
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

  for (const spec of phase1Operations) {
    const op = paths[spec.route]?.[spec.method];
    const label = `${spec.method.toUpperCase()} ${spec.route}`;
    if (!op) {
      errors.push(`Missing operation ${label} in OpenAPI`);
      continue;
    }

    if (!hasCookieSecurity(op)) {
      errors.push(`${label}: must declare security using cookie 'sesion_docente'`);
    }
    if (spec.operationId && op.operationId !== spec.operationId) {
      errors.push(`${label}: must declare operationId '${spec.operationId}'`);
    }

    if (spec.requestSchema &&
        (op.requestBody?.required !== true ||
         op.requestBody?.content?.['application/json']?.schema?.$ref !== spec.requestSchema)) {
      errors.push(`${label}: must require the JSON request ${spec.requestSchema}`);
    }

    for (const name of spec.uuidParams ?? []) {
      const param = (op.parameters ?? []).find(
        (entry) => entry?.in === 'path' && entry.name === name,
      );
      const schema = resolveSchema(doc, param?.schema);
      if (param?.required !== true || schema?.type !== 'string' || schema.format !== 'uuid') {
        errors.push(`${label}: the parameter '${name}' must be a required UUID`);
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
          `${label}: missing required header '${headerSpec.name}'`,
        );
      } else if (
        headerSpec.format &&
        resolveSchema(doc, headerParam.schema)?.format !== headerSpec.format
      ) {
        errors.push(
          `${label}: header '${headerSpec.name}' must use format '${headerSpec.format}'`,
        );
      }
    }

    const noBody = new Set(spec.noBodyStatuses ?? []);
    const responses = op.responses ?? {};
    for (const status of spec.statuses) {
      const response = responses[status];
      if (!response) {
        errors.push(`${label}: missing HTTP response ${status}`);
        continue;
      }

      const requiredHeaders = spec.requiredResponseHeaders?.[status] ?? [];
      const responseHeaders = response.headers ?? {};
      for (const reqHeader of requiredHeaders) {
        const header = Object.entries(responseHeaders).find(
          ([name]) => name.toLowerCase() === reqHeader.toLowerCase(),
        )?.[1];
        if (!header) {
          errors.push(`${label} [${status}]: missing response header '${reqHeader}'`);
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
              `${label} [${status}]: invalid schema or example for header '${reqHeader}'`,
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
            errors.push(`${label} [${status}]: missing binary schema for '${mime}'`);
          }
        }
        continue;
      }

      const isEventStream = spec.eventSchemas && status === '200';
      const mime = isEventStream ? 'text/event-stream' : 'application/json';
      const schema = response.content?.[mime]?.schema;
      if (!schema) {
        const responseType = isEventStream ? mime : 'JSON';
        errors.push(`${label} [${status}]: missing ${responseType} response body`);
      } else if (isEventStream) {
        const variants = schema['x-event-data']?.oneOf;
        if (schema.type !== 'string' || !Array.isArray(variants) ||
            variants.length !== spec.eventSchemas.length ||
            !spec.eventSchemas.every((ref) =>
              variants.some((variant) => variant?.$ref === ref && resolveSchema(doc, variant)))) {
          errors.push(`${label} [200]: must describe both exam event schemas`);
        }
      } else {
        const expectedSchema = spec.jsonSchemas?.[status] ?? spec.errorSchema;
        if (expectedSchema && schema.$ref !== expectedSchema) {
          errors.push(`${label} [${status}]: must return ${expectedSchema}`);
        }
      }
    }
  }

  const createSubjectSchema = resolveSchema(
    doc,
    doc?.components?.schemas?.AltaMateriaParaleloDto,
  );
  const codeProp = resolveSchema(doc, createSubjectSchema?.properties?.codigo);
  if (
    codeProp?.pattern !== '^[A-Z]{3}-\\d{3}$' ||
    codeProp?.minLength !== 7 ||
    codeProp?.maxLength !== 7
  ) {
    errors.push(
      "components.schemas.AltaMateriaParaleloDto.codigo: must require pattern '^[A-Z]{3}-\\\\d{3}$' with an exact length of 7",
    );
  }
  const subjectNameProp = resolveSchema(
    doc,
    createSubjectSchema?.properties?.nombre,
  );
  if (subjectNameProp?.maxLength !== 200) {
    errors.push(
      'components.schemas.AltaMateriaParaleloDto.nombre: must require maxLength 200',
    );
  }

  const createSectionSchema = resolveSchema(
    doc,
    doc?.components?.schemas?.AltaParalelo,
  );
  const designationProp = resolveSchema(
    doc,
    createSectionSchema?.properties?.designacion,
  );
  if (
    designationProp?.pattern !== '^Paralelo [1-7]$' ||
    designationProp?.minLength !== 10 ||
    designationProp?.maxLength !== 10
  ) {
    errors.push(
      "components.schemas.AltaParalelo.designacion: must require pattern '^Paralelo [1-7]$' with an exact length of 10",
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

  const bookletUploadSchema = assertObjectWithFields(
    doc,
    doc?.components?.schemas?.CargaCuadernillo,
    'components.schemas.CargaCuadernillo',
    {
      inscripcionId: { type: 'string', format: 'uuid' },
      paginas: { type: 'array' },
    },
    errors,
  );
  const pagesProp = resolveSchema(
    doc,
    bookletUploadSchema?.properties?.paginas,
  );
  if (pagesProp?.minItems !== 1 || pagesProp?.maxItems !== 10) {
    errors.push(
      'components.schemas.CargaCuadernillo.paginas: must require minItems 1 and maxItems 10',
    );
  }

  const confirmation = assertObjectWithFields(
    doc,
    doc?.components?.schemas?.ConfirmacionReferencia,
    'components.schemas.ConfirmacionReferencia',
    {
      ejercicioId: { type: 'string', format: 'uuid' },
      referenciaVersionBase: { type: 'string', format: 'uuid' },
      pasos: { type: 'array' },
    },
    errors,
  );
  const steps = resolveSchema(doc, confirmation?.properties?.pasos);
  if (steps?.minItems !== 1 || steps.maxItems !== 100 ||
      steps.items?.$ref !== '#/components/schemas/PasoReferencia') {
    errors.push('components.schemas.ConfirmacionReferencia.pasos: must require 1–100 PasoReferencia items');
  }

  // The frozen 0.3.0 contract precedes the comparison link.
  if (doc?.info?.version !== '0.3.0') {
    const detail = doc?.components?.schemas?.DetalleCuadernilloFase1;
    const comparison = resolveSchema(doc, detail?.properties?.referenciaComparada);
    if (!detail?.required?.includes('referenciaComparada') || !isNullableSchema(comparison)) {
      errors.push('DetalleCuadernilloFase1.referenciaComparada: must be required and nullable');
    }
    const context = 'DetalleCuadernilloFase1.referenciaComparada';
    const reference = assertObjectWithFields(
      doc,
      comparison && { ...comparison, nullable: false },
      context,
      {
        referenciaVersion: { type: 'string', format: 'uuid' },
        cuadernilloVersion: { type: 'integer' },
        ejercicios: { type: 'array' },
      },
      errors,
    );
    if (
      reference?.properties?.cuadernilloVersion?.minimum !== 1 ||
      reference?.properties?.ejercicios?.items?.$ref !== '#/components/schemas/EjercicioReferencia'
    ) {
      errors.push(context + ': must describe the booklet version and the compared exercises');
    }
  }

  const uniqueErrors = Array.from(new Set(errors));
  if (uniqueErrors.length > 0) {
    throw new Error(uniqueErrors.join('\n'));
  }

  return { ok: true };
}
