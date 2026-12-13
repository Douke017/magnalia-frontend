# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY angular.json ngsw-config.json tsconfig.json tsconfig.app.json ./
COPY scripts ./scripts
COPY public ./public
COPY src ./src

ARG MAGNALIA_API_URL=""
ENV MAGNALIA_API_URL=${MAGNALIA_API_URL}
RUN npm run config:runtime && npm run build

FROM nginx:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=builder /app/dist/frontend/browser /usr/share/nginx/html

ENV API_UPSTREAM=http://api:3000 \
    PORT=8080 \
    NGINX_ENVSUBST_FILTER="^(PORT|API_UPSTREAM)$"

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:${PORT}/ || exit 1
