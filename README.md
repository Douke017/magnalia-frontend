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

- **Mismo origen (por defecto, Docker/Nginx o proxy local):** `MAGNALIA_API_URL` vacío → todas las llamadas usan `/api/...`.
- **Origen separado (AWS Amplify Hosting):** define `MAGNALIA_API_URL=https://api.tu-dominio.com` en las variables de entorno de Amplify. El paso `npm run config:runtime` genera `public/runtime-config.js` durante el build sin modificar código fuente.

## Despliegue

### AWS Amplify Hosting
El archivo `amplify.yml` configura automáticamente Node 22, `npm ci`, `npm run config:runtime`, `npm run build`, la salida `dist/frontend/browser` y cabeceras `no-cache` para la PWA. Añade la regla de rewrite SPA (`200`) hacia `/index.html` en Amplify Hosting.

### Docker / Nginx
```bash
docker build -t magnalia-frontend:local .
docker run --rm -p 8080:8080 -e API_UPSTREAM=http://host.docker.internal:3000 magnalia-frontend:local
```

## Privacidad PWA

`ngsw-config.json` excluye explícitamente `!/api` y `!/api/**` del Service Worker y mantiene `dataGroups: []` para no almacenar datos académicos ni binarios en caché del navegador.
