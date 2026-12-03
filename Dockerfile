# Pinned to an exact version so Dependabot can propose each Node.js and Alpine security update as a pull request.
FROM node:22.23.5-alpine3.24

RUN apk add --no-cache su-exec tini
WORKDIR /app
COPY package.json server.js LICENSE NOTICE ./
COPY lib ./lib
COPY public ./public
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# Files keep the permissions they had on the build machine. Make the app readable (not
# writable) for the unprivileged user, even when it is built from a locked-down folder.
RUN chmod -R a+rX,go-w /app && chmod 755 /usr/local/bin/docker-entrypoint.sh \
 && mkdir -p /data && chown node:node /data

ENV NODE_ENV=production PORT=7575 DATA_DIR=/data
EXPOSE 7575
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1

ENTRYPOINT ["/sbin/tini", "--", "docker-entrypoint.sh"]
CMD ["node", "server.js"]
