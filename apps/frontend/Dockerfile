# Build from the repo root: docker build -f apps/frontend/Dockerfile -t distrohub/frontend:dev .
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY apps/gateway/package.json apps/gateway/
COPY apps/workers/package.json apps/workers/
COPY packages/shared/package.json packages/shared/
RUN npm ci --workspace @distrohub/frontend
COPY apps/frontend apps/frontend
# Vite bakes these into the bundle; the defaults are the paths behind the cluster Ingress
ARG VITE_API_URL=/api
ARG VITE_KEYCLOAK_URL=http://localhost/auth
RUN npm run build -w @distrohub/frontend

# runs as a non-root user (uid 101) on port 8080
FROM nginxinc/nginx-unprivileged:alpine
COPY apps/frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/frontend/dist /usr/share/nginx/html
EXPOSE 8080
