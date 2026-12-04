# Magnalia · Frontend PWA Docente (UCB Cochabamba)

Aplicación web progresiva (PWA) en Angular 22 y TypeScript orientada a dispositivos móviles para el ingreso docente institucional, la consulta de **«Mis paralelos»**, el detalle de cada asignación y el cierre de sesión seguro.

## Requisitos de entorno

- Node.js `>=22.22.3 <23.0.0` (archivo `../.nvmrc`).
- npm `>=10.0.0` (dependencias fijadas en `package-lock.json`).

## Estructura de `src/app/`

La aplicación separa responsabilidades por capa, usa carga diferida (`loadChildren` / `loadComponent`), componentes presentacionales (*Dumb*) desacoplados de HTTP, contenedores inteligentes (*Smart*), stores reactivos con Signals de Angular y pipes puros. Cada componente visual mantiene archivos hermanos `.ts`, `.html` y `.css` (con pruebas en `.spec.ts`).

```text
src/app/
├── core/
│   ├── auth/
│   │   ├── browser-navigation.token.ts        # Abstracción testeable de window.location.assign
│   │   ├── logout-pending-storage.token.ts    # Indicador booleano en sessionStorage sin datos académicos
│   │   ├── auth-api.service.ts                # GET /api/auth/google y POST /api/auth/logout (observe: response)
│   │   └── auth-session.store.ts              # Signal Store de sesión/cierre persistente ante recargas (204/401/5xx)
│   └── contracts/
│       ├── openapi.generated.ts               # Tipos generados automáticamente desde backend/contracts/openapi.json
│       ├── contract-type-compat.ts            # Comprobación compilada de compatibilidad exacta con ParalelosApiService
│       └── openapi-contract.spec.ts           # Pruebas de regresión del contrato OpenAPI (incl. mutaciones de tipo)
├── shared/
│   ├── pipes/
│   │   ├── etiqueta-semestre.pipe.ts          # Pipe puro: '1-2026' -> 'Semestre 1-2026'
│   │   └── conteo-asignaciones.pipe.ts        # Pipe puro de pluralización de paralelos
│   └── ui/estado-consulta/                    # Componente presentacional reutilizable sin HTTP ni dominio
├── layout/docente/                            # Cabecera Magnalia borgoña compartida, cierre centralizado y router-outlet
├── features/
│   ├── auth/
│   │   ├── auth.routes.ts                     # Ruta lazy /login
│   │   └── pages/login/                       # Pantalla editorial de acceso docente con Google y reintento de cierre
│   └── paralelos/
│       ├── paralelos.routes.ts                # Rutas lazy /paralelos y /paralelos/:id
│       ├── data-access/                       # Tipos derivados de OpenAPI, cliente HTTP y stores acotados por página (MisParalelosStore, ParaleloDetalleStore)
│       ├── ui/
│       │   ├── paralelo-card/                 # Tarjeta presentacional (enlace completo accesible)
│       │   └── paralelo-detalle-card/         # Ficha presentacional del detalle
│       └── pages/
│           ├── mis-paralelos/                 # Contenedor Smart con MisParalelosStore acotado a la página
│           └── paralelo-detalle/              # Contenedor Smart con ParaleloDetalleStore acotado al ciclo de vida de la página
├── app.routes.ts                          # Rutas públicas: /login, /paralelos, /paralelos/:id
└── app.config.ts                          # HttpClient, Router y Service Worker PWA
```

## Comandos reproducibles

```bash
# 1. Instalación limpia desde package-lock.json
npm ci

# 2. Pruebas unitarias y de componentes sin modo vigilancia (Vitest)
npm exec -- ng test --watch=false

# 3. Regenerar tipos TypeScript con @hey-api/openapi-ts desde backend/contracts/openapi.json
npm run contract:generate

# 4. Verificación automática de OpenAPI, tipos generados y compilación de tipos consumidos (tsc sin shell)
npm run contract:check
# O contra la API en ejecución:
npm run contract:check -- http://localhost:3000/api/docs-json

# 5. Pruebas de regresión de las herramientas de contrato (nullable, enums y rutas con espacios)
npm run contract:test

# 6. Compilación de producción con Service Worker PWA
npm run build

# 7. Servidor de desarrollo con proxy mismo origen hacia http://localhost:3000
npm start
```

## Comunicación mismo origen, contrato HTTP y privacidad del caché PWA

- **Proxy de desarrollo (`proxy.conf.json`):** reenvía `/api` y `/mock-idp` a `http://localhost:3000` conservando mismo origen (`changeOrigin: false`) para que la cookie `HttpOnly` `sesion_docente` funcione en navegador local.
- **Modo compilado:** el backend NestJS sirve `dist/frontend/browser` en el mismo origen configurando `FRONTEND_DIST_PATH=../frontend/dist/frontend/browser`.
- **Contrato verificado y generación de tipos:** `scripts/generate-openapi-types.mjs` usa `@hey-api/openapi-ts` (`devDependency` con soporte nativo para `typescript@6.0.3`, cero impacto en el bundle) para generar `src/app/core/contracts/openapi.generated.ts` (tipos de DTO y respuestas, incluyendo `nullable` y `enum`). `scripts/verify-openapi-contract.mjs` y `scripts/openapi-contract-rules.mjs` validan las 5 operaciones, estados HTTP, seguridad por cookie `sesion_docente`, cuerpos obligatorios y no nulabilidad de campos requeridos, comprueban sincronización contra `openapi.generated.ts` e invocan `node_modules/typescript/bin/tsc` mediante `process.execPath` con `shell: false` (seguro ante rutas con espacios en Windows). Las pruebas `openapi-contract.spec.ts` y `scripts/contract-tooling.test.mjs` cubren mutaciones del contrato, campos `nullable`, nuevos `enum` y campos ausentes exigidos por el cliente.
- **Privacidad del Service Worker (`ngsw-config.json`):** únicamente precarga recursos estáticos públicos del shell y activos de `public/` (incluida `public/images/magnalia-login-cuadernillo.jpg`). Excluye explícitamente `!/api`, `!/api/**`, `!/mock-idp` y `!/mock-idp/**` de `navigationUrls` y mantiene `dataGroups: []`, verificado por `pwa-cache.spec.ts` y en `Cache Storage` de Chrome (`0` entradas `/api`).

## Resultados de verificación móvil e integración (NestJS + SQLite)

> **Proveedor usado en el recorrido integrado local:** montaje de prueba aislado con el doble `ControlledIdentityProvider` sobre el backend NestJS compilado y una base SQLite temporal migrada y poblada con `seedDemoData` (`ana.martinez@ucb.edu.bo` y `lucia.vargas@ucb.edu.bo`). El ingreso interactivo con **Google OpenID Connect real** queda pendiente de credenciales OAuth2/OIDC institucionales registradas.

| Escenario | Proveedor | Resultado |
| --- | --- | --- |
| Contrato OpenAPI (`backend/contracts/openapi.json` y `/api/docs-json`) | NestJS real | Aprobado (`npm run contract:check`) |
| Consulta sin sesión (`/paralelos` → `401`) | NestJS + SQLite | Redirige a `/login?motivo=sesion` sin datos académicos |
| Ingreso y lista con dos paralelos de la misma materia (`Cálculo I` A y B + `Álgebra Lineal` A) | Montaje de prueba (Nest + SQLite) | Aprobado, orden preservado, 0 desbordamiento horizontal en `360px` y `390px`, botones `>= 44px` |
| Detalle y recarga directa por URL (`/paralelos/:id`) | Montaje de prueba (Nest + SQLite) | Aprobado (`MAT-101`, `Paralelo B`, `1-2026`), cabecera con `‹ Mis paralelos` |
| Identificador mal formado (`400`) y paralelo ajeno (`404`) | Montaje de prueba (Nest + SQLite) | Distingue «Enlace de paralelo inválido» y «Paralelo no encontrado», ambos con retorno a `/paralelos` |
| Cierre de sesión (`POST /api/auth/logout` → `204`) y reingreso bloqueado (`401`) | Montaje de prueba (Nest + SQLite) | Oculta contenido académico hasta navegar a `/login?motivo=cerrada` sin peticiones rezagadas; nueva consulta a `/paralelos` devuelve `401` |
| Cierre fallido (`503`) + recarga / visita a `/login` y regreso atrás + reintento (`204`) | Montaje de prueba (Nest + SQLite) | Conserva `magnalia_cierre_pendiente=1` en `sessionStorage` sin datos académicos; tanto en `/paralelos/:id` como en `/login` bloquea un nuevo ingreso, mantiene oculta la materia con `0` llamadas a `/api/paralelos` y ofrece «Reintentar cierre» hasta confirmar `204` o `401` |
| Cancelación HTTP al salir de pantalla (`401` tardío de detalle vs. `401` vigente) | Montaje de prueba (Nest + SQLite) | Al volver de `/paralelos/:id` a `/paralelos`, la consulta retenida se cancela y un `401` tardío deja intacta la lista; un `401` sobre la consulta vigente del detalle sí redirige a `/login?motivo=sesion` |
| Navegación por teclado (`Tab` + `Enter` en «Saltar al contenido principal» desde detalle) | Montaje de prueba (Nest + SQLite) | Conserva la URL con el UUID del paralelo y mueve el foco a `<main id="contenido-principal">` |
| Docente sin asignaciones (`200 []`) | Montaje de prueba (Nest + SQLite) | Muestra «Aún no tienes paralelos asignados» diferenciado de error |
| Privacidad de Service Worker (`Cache Storage`) | Navegador móvil + PWA compilada | Recursos estáticos públicos en caché, `0` respuestas `/api` |

### Capturas móviles anonimizadas (`390×844`)

- [01-login-390.png](docs/capturas/01-login-390.png) — Pantalla de ingreso Magnalia
- [02-mis-paralelos-390.png](docs/capturas/02-mis-paralelos-390.png) — Lista «Mis paralelos» con dos paralelos de `MAT-101`
- [03-paralelo-detalle-390.png](docs/capturas/03-paralelo-detalle-390.png) — Detalle de `MAT-101 · Paralelo B` tras recarga por URL
- [04-lista-vacia-390.png](docs/capturas/04-lista-vacia-390.png) — Estado vacío (`200 []`) sin asignaciones
