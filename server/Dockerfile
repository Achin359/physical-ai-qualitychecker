# API service: database, sign-in, every score, the pipeline and its worker. Build from the repo root:
#   docker build -f server/Dockerfile .
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund --omit=dev
COPY shared /app/shared
COPY server/ ./
ENV NODE_ENV=production API_PORT=4000
EXPOSE 4000
CMD ["bash", "scripts/start.sh"]
