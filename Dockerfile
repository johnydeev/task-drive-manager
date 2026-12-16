# syntax=docker/dockerfile:1.7
# Base: Debian slim para compatibilidad con módulos nativos (sharp, canvas, etc.)
FROM node:20-bookworm-slim AS base
WORKDIR /app

# --- Stage: deps ---
FROM base AS deps
COPY package.json package-lock.json* ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --include=dev

# --- Stage: builder ---
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Suprimir warning de serwist con turbopack — usamos webpack a propósito.
ENV SERWIST_SUPPRESS_TURBOPACK_WARNING=1
ENV NEXT_TELEMETRY_DISABLED=1
# El chequeo de TypeScript de `next build` pasa los ~2 GB de heap por defecto de Node 20
# ("JavaScript heap out of memory"). Solo en este stage: no afecta al contenedor que corre.
ENV NODE_OPTIONS=--max-old-space-size=4096

# Marca de la app. Las NEXT_PUBLIC_* se hornean en el BUILD, así que hay que pasarlas acá
# (no alcanza con el .env de runtime). Sin build-arg, la app usa el default "Task Drive Manager".
# Para conservar una marca propia:
#   docker build --build-arg NEXT_PUBLIC_APP_NAME="Tu Marca" --build-arg NEXT_PUBLIC_APP_SHORT_NAME="Marca" ...
ARG NEXT_PUBLIC_APP_NAME
ARG NEXT_PUBLIC_APP_SHORT_NAME
# Clave VAPID pública (notificaciones push). Sin ella la UI de "Avisos" no se muestra.
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ENV NEXT_PUBLIC_APP_NAME=$NEXT_PUBLIC_APP_NAME
ENV NEXT_PUBLIC_APP_SHORT_NAME=$NEXT_PUBLIC_APP_SHORT_NAME
ENV NEXT_PUBLIC_VAPID_PUBLIC_KEY=$NEXT_PUBLIC_VAPID_PUBLIC_KEY

RUN npm run build

# --- Stage: runner ---
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Usuario no-root.
RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://localhost:3000/api/health',{redirect:'manual'}).then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
