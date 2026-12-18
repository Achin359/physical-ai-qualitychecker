# Web service: the pages only. It holds no scoring code and no secrets; /api is passed to the API service.
# Build from the repo root:  docker build -f web/Dockerfile --build-arg API_URL=http://api:4000 .
FROM node:22-bookworm-slim AS build
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund --include=dev
COPY shared /app/shared
COPY web/ ./
# where the API service listens, seen from this container (fixed into the build's routes)
ARG API_URL=http://api:4000
ENV API_URL=$API_URL NEXT_TELEMETRY_DISABLED=1
RUN npx next build && node scripts/check-no-formulas.mjs && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app/web
COPY --from=build /app/web ./
COPY --from=build /app/shared /app/shared
ENV NODE_ENV=production PORT=3000 NEXT_TELEMETRY_DISABLED=1
EXPOSE 3000
CMD ["sh", "-c", "node node_modules/next/dist/bin/next start -H 0.0.0.0 -p ${PORT}"]
