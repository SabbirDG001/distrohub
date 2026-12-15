# Build from the repo root: docker build -f apps/gateway/Dockerfile -t distrohub/gateway:dev .
FROM node:26-alpine AS deps
WORKDIR /app
# every workspace manifest, so `npm ci` matches the lockfile
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY apps/gateway/package.json apps/gateway/
COPY apps/workers/package.json apps/workers/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev --workspace @distrohub/gateway

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app ./
COPY apps/gateway/src apps/gateway/src
USER node
WORKDIR /app/apps/gateway
EXPOSE 4000
CMD ["node", "src/server.ts"]
