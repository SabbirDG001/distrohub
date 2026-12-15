# Build from the repo root: docker build -f apps/workers/Dockerfile -t distrohub/workers:dev .
FROM node:26-alpine AS deps
WORKDIR /app
# every workspace manifest, so `npm ci` matches the lockfile
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY apps/gateway/package.json apps/gateway/
COPY apps/workers/package.json apps/workers/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev --workspace @distrohub/workers

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app ./
COPY packages/shared/src packages/shared/src
COPY apps/workers/src apps/workers/src
USER node
WORKDIR /app/apps/workers
EXPOSE 3100
CMD ["node", "src/main.ts"]
