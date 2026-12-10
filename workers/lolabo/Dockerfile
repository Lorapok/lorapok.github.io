FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY agent/package.json agent/package-lock.json ./agent/
RUN npm --prefix agent ci --no-audit --no-fund
COPY agent/*.ts ./agent/
COPY agent/tsconfig.json ./agent/
RUN npm --prefix agent run build && npm --prefix agent prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/agent ./agent
COPY --chown=node:node public/blog/posts.json ./public/blog/posts.json
COPY --chown=node:node workers/lolabo/runner.mjs ./runner.mjs
USER node
EXPOSE 8080
CMD ["node", "runner.mjs"]
