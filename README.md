# Magnalia · Frontend PWA Docente

Aplicación web progresiva (PWA) en Angular 22 y TypeScript para el ingreso docente con Google OIDC, gestión de paralelos, elementos y nómina, carga de exámenes, edición versionada de referencias, captura móvil de cuadernillos, seguimiento por SSE y descarga de informes PDF.

## Requisitos

- Node.js `>=22.0.0 <23.0.0` y npm `>=10.0.0` (o Docker).

## Comandos principales

```bash
npm ci
npm start                  # desarrollo con proxy /api -> http://localhost:3000
npm run ci                 # contract:check + tests + build de producción
npm run contract:generate  # regenerar tipos desde contracts/openapi.json
```

## Configuración por entorno (12-Factor)

- **Mismo origen (obligatorio para OpenAPI `0.6.1` — AWS Amplify Rewrite Proxy, Docker/Nginx o proxy local):** deja `MAGNALIA_API_URL` vacío → todas las llamadas (`/api/...`, SSE y `/api/auth/google/callback`) viajan por el mismo origen HTTPS de la PWA. El contrato `0.6.1` entrega la sesión exclusivamente en la cookie `HttpOnly` `sesion_docente`, por lo que servir `/api` desde el mismo origen evita fallos en navegadores que bloquean cookies de terceros (Safari/iOS, Firefox, Chrome).
- **Entornos controlados:** `MAGNALIA_API_URL` solo debe configurarse si se usa un subdominio del mismo sitio compatible con el atributo de cookie del servidor; nunca para despliegues cross-site con cookies de terceros bloqueadas. El paso `npm run config:runtime` genera `public/runtime-config.js` durante el build sin modificar código fuente.

## Despliegue

### AWS Amplify Hosting
El archivo `amplify.yml` configura automáticamente Node 22, `npm ci`, `npm run config:runtime`, `npm run build`, la salida `dist/frontend/browser` y cabeceras `no-cache` para la PWA.

En **Amplify Hosting → Rewrites and redirects**, configura estas dos reglas **en este orden exacto** (el destino del proxy debe usar HTTPS, por ejemplo Caddy):

```json
[
  {
    "source": "/api/<*>",
    "target": "https://api.tu-dominio.com/api/<*>",
    "status": "200"
  },
  {
    "source": "</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webmanifest)$)([^.]+$)/>",
    "target": "/index.html",
    "status": "200"
  }
]
```

### Docker / Nginx
```bash
docker build -t magnalia-frontend:local .
docker run --rm -p 8080:8080 -e API_UPSTREAM=http://host.docker.internal:3000 magnalia-frontend:local
```

## Privacidad PWA

`ngsw-config.json` excluye explícitamente `!/api` y `!/api/**` del Service Worker y mantiene `dataGroups: []` para no almacenar datos académicos ni binarios en caché del navegador.
