# The image of the app as a server of its own, from Next's standalone output
# (B3.10, ADR-009, item 9). CI builds it and smoke tests it on every push to
# main and publishes it nowhere.
#
# The build reads the configuration to load each route's module, so it takes
# values as build arguments, which may be fictitious and connect to nothing.
# The arguments stay in the build stage. The server reads its configuration
# again when it starts, except what the root layout fixes into the prerendered
# pages at build time: the browser's error-reporting DSN, release and
# environment. No argument declares the DSN, so this image's pages report
# nothing from the browser. The arguments are only those a local or ci APP_ENV
# needs: a staging or production APP_ENV requires more at build time, which
# this stage does not declare.
#
# To sign in, a container needs BETTER_AUTH_URL, the origin the browser reaches
# it at, and BETTER_AUTH_SECRET. Without the first, Better Auth takes the
# address the server listens on (HOSTNAME below) as the app's origin and
# refuses a sign-in from the browser's origin; without the second, it refuses
# to sign with its default secret under NODE_ENV=production, and a sign-in
# fails. The smoke test needs neither: the health check and the home do not go
# through Better Auth.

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
# The server writes in these folders while it runs, so they belong to the user
# it runs as: the prerender cache in .next, and, with MAILER_ADAPTER=file, each
# e-mail in .mailbox.
RUN mkdir .next .mailbox && chown node:node .next .mailbox
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
