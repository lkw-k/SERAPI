# syntax=docker/dockerfile:1
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:26-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* 값은 빌드 시점에 번들에 들어간다
ARG NEXT_PUBLIC_GATEWAY_URL
ARG NEXT_PUBLIC_MODEL_ID=gemma-4-26b-a4b-it
ARG NEXT_PUBLIC_EMBED_MODEL_ID=qwen3-embedding-4b
ARG NEXT_PUBLIC_BASE_PATH=/team-aing/serapi
RUN npm run build

# 실행 단계: standalone 결과물만 복사 (node_modules 전체를 싣지 않는다)
FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=127.0.0.1 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
