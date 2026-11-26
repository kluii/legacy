# klui — multi-stage build (see docs/05-deployment.md)
# Stage 1: install + build (web vite bundle, server tsc, prisma client)
FROM node:22-slim AS build
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
COPY package.json package-lock.json ./
COPY tsconfig.base.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY server server
COPY web web
RUN cd server && npx prisma generate \
    && cd /app \
    && npm run build

# Stage 2: production runtime (prod-only deps, dist, prisma schema+migrations)
FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    PORT=8080
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev
COPY server/prisma server/prisma
# OG card renderer reads the bundled Inter subset at runtime (server/assets/fonts).
COPY server/assets server/assets
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist
COPY --from=build /app/node_modules/.prisma node_modules/.prisma
RUN chown -R node:node /app
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/bin/sh","-c","node_modules/.bin/prisma migrate deploy --schema server/prisma/schema.prisma && exec node server/dist/server.js"]