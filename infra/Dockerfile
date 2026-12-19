FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN npm install -g pnpm@10.33.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
FROM base AS backend
ENV NODE_ENV=production
USER node
CMD ["pnpm","api"]
FROM base AS frontend
ARG API_INTERNAL_URL=http://api:4000
RUN pnpm build
ENV NODE_ENV=production
USER node
CMD ["pnpm","exec","next","start","apps/web"]
