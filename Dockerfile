# -------------
FROM node:19 AS BUILD

WORKDIR /usr/src

COPY package*.json ./
COPY decorate-angular-cli.js ./
#COPY angular.json ./
COPY nx.json ./
COPY tsconfig.base.json ./

RUN npm install

COPY libs libs
RUN mkdir apps

COPY apps/frontend apps/frontend
COPY apps/backend apps/backend 
COPY apps/downloader apps/downloader 

RUN npx nx run-many --parallel --target=build --configuration=production --projects=frontend,backend,downloader 
#RUN npx nx run frontend:build:production
#RUN npx nx run backend:build:production

# -------------
FROM node:19

WORKDIR /usr/src

COPY package*.json ./
COPY --from=BUILD /usr/src/dist dist/ 

RUN npm ci --omit=dev

ENV PORT=3000
# AUTHENT_JWT_SECRET, USERS_AUTHORIZED and USERS_ADMIN must be given at runtime
#ENV AUTHENT_GOOGLE_CLIENT_ID=

VOLUME ["/frontend"]
VOLUME ["/nas"]
VOLUME ["/downloaded"]
VOLUME ["/progress"]
EXPOSE 3000

# cp and not mv, so that the same container can restart
CMD cp -r dist/apps/frontend/. /frontend && exec node dist/apps/backend/main.js

