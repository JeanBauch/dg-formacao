# The image of the app as a server of its own, from Next's standalone output
# (B3.10, ADR-009, item 9). CI builds it and smoke tests it on every push to
# main and publishes it nowhere. The build reads the configuration to load each
# route's module, so it takes values as build arguments, which may be fictitious
# and connect to nothing: the server reads its own again when it starts. The
# arguments stay in the build stage.

FROM node:24-bookworm-slim AS build
WORKDIR /app
# pnpm, in the version package.json names (packageManager).
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG APP_ENV
ARG SIGNUP_ENABLED
ARG MAILER_ADAPTER
ARG DATABASE_URL
ENV BUILD_STANDALONE=true
RUN pnpm build

FROM node:24-bookworm-slim
ENV NODE_ENV=production
# server.js listens on HOSTNAME, which Docker would fill with the container's id.
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
WORKDIR /app
# The server writes the prerender cache in .next while it runs, so that folder
# and what it holds belong to the user the server runs as.
RUN mkdir .next && chown node:node .next
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
