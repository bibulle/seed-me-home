# ------------- Build
FROM node:24 AS build
WORKDIR /usr/src

COPY package*.json ./
RUN npm ci

# Nx reads the configuration of the lint and of the tests too, to know the targets of each project
COPY nx.json tsconfig.base.json eslint.config.mjs jest.config.ts jest.preset.js ./
COPY libs libs
COPY apps apps
RUN npx nx run-many --parallel --target=build --configuration=production --projects=frontend,backend,downloader

# ------------- Dependencies of the servers (the full image can compile the native modules)
FROM node:24 AS dependencies
WORKDIR /usr/src

COPY package*.json ./
RUN npm ci --omit=dev

# ------------- Image
# Same Debian version as above, needed by the native modules
FROM node:24-slim
WORKDIR /usr/src

# The package managers are not used at runtime: without them, no need to follow their vulnerabilities
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn* /opt/yarn*

ENV NODE_ENV=production
ENV PORT=3000
# AUTHENT_JWT_SECRET, USERS_AUTHORIZED and USERS_ADMIN must be given at runtime

COPY package.json ./
COPY --from=dependencies /usr/src/node_modules node_modules/
COPY --from=build /usr/src/dist dist/

VOLUME ["/frontend", "/nas", "/downloaded", "/progress"]
EXPOSE 3000

# Nothing is written outside the volumes: the image can run as any user, for example with "--user node"
# or securityContext.runAsUser, provided that this user can write in the volumes.
# cp and not mv, so that the same container can restart
CMD ["/bin/sh", "-c", "cp -r dist/apps/frontend/. /frontend && exec node dist/apps/backend/main.js"]
