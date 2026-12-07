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

  // Operaciones de Fase 1 · Base académica y nómina (tarea 2.2):
  // Los esquemas de cuerpo/respuesta se validan vía openapi.generated.ts + tsc;
  // aquí se comprueba lo que TypeScript no demuestra: presencia, cookie y códigos HTTP.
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
      statuses: ['201', '400', '401', '404'],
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

    const responses = op.responses ?? {};
    for (const status of spec.statuses) {
      if (!responses[status]) {
        errors.push(`${label}: falta la respuesta HTTP ${status}`);
      } else if (!responses[status]?.content?.['application/json']?.schema) {
        errors.push(`${label} [${status}]: falta el cuerpo JSON de la respuesta`);
      }
    }
  }

  const uniqueErrors = Array.from(new Set(errors));
  if (uniqueErrors.length > 0) {
    throw new Error(uniqueErrors.join('\n'));
  }

  return { ok: true };
}
