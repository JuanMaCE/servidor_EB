FROM node:22-alpine AS build

WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm run build


FROM nginx:1.29-alpine

RUN apk add --no-cache openssl

COPY docker/10-generate-cert.sh /docker-entrypoint.d/
COPY docker/default.conf.template /etc/nginx/templates/
COPY docker/snippets/ /etc/nginx/templates/snippets/
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80 443
