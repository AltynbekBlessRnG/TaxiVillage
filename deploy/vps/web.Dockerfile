# Caddy with the built admin panel and the legal pages baked in.
FROM node:20-bullseye-slim AS admin
WORKDIR /admin
COPY admin/package*.json ./
RUN npm ci
COPY admin ./
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM caddy:2-alpine
COPY deploy/vps/Caddyfile /etc/caddy/Caddyfile
COPY --from=admin /admin/dist /srv/admin
COPY docs/*.html docs/*.png /srv/docs/
