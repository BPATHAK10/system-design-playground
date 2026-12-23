# Images for production (compose.yaml, run with make: see `make help`):
#   web   the built site, served by nginx, passing /api on to the API
#   api   the API for accounts and data, Node with nothing else
# The command-line tool:   docker build --target cli -t sdp .
#                          docker run --rm -v "$PWD:/work" -w /work sdp check board.json

# The build's output is the same on any machine, so it runs on the builder's
# own platform even when making images for another (make ship).
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
# Not /app: built from a folder of that name, Vite leaves out the landing
# page (dist/index.html), taking it for the project's own app/ folder.
WORKDIR /build
COPY package*.json ./
# No install scripts: a compromised package can't run code at build time.
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY . .
# Compressed copies beside the files: nginx sends them as they are
# (gzip_static) instead of compressing on every request.
RUN npm run build \
  && find dist -type f -size +1k \
    \( -name '*.html' -o -name '*.js' -o -name '*.css' -o -name '*.json' \
       -o -name '*.svg' -o -name '*.md' -o -name '*.txt' \) \
    -exec gzip -9 -k {} +

FROM node:22-alpine AS cli
# The tool runs straight from source: Node 22 reads TypeScript itself.
COPY package.json /sdp/package.json
COPY src /sdp/src
COPY bin /sdp/bin
ENTRYPOINT ["node", "/sdp/bin/sdp.ts"]

# The API needs Node alone: no npm, Yarn or headers (about 40 MB), and its
# own few files. Copying the result onto an empty image drops the removed
# files for good, where a later layer would only hide them.
FROM node:22-alpine AS api-files
RUN rm -rf /usr/local/lib/node_modules /usr/local/include \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-* \
    /usr/local/share/doc /usr/local/share/man /root/.npm \
  && mkdir -p /data && chown node:node /data
COPY package.json /app/package.json
COPY server /app/server
COPY src/model/userData.ts /app/src/model/userData.ts

FROM scratch AS api
COPY --from=api-files / /
LABEL project=system-design
USER node
WORKDIR /app
ENV NODE_ENV=production DATA_FILE=/data/sdp.sqlite PORT=8787
EXPOSE 8787
# A modest heap: enough to answer the fullest account (10 MB) with room to
# spare; SQLite keeps the rest on disk.
CMD ["node", "--disable-warning=ExperimentalWarning", "--max-old-space-size=96", "server/main.ts"]

# nginx in its slim build (no extra modules), run without root: its
# config listens on 8080 and keeps temporary files in /tmp.
FROM nginx:alpine-slim AS web
LABEL project=system-design
COPY deploy/nginx.conf deploy/security-headers.conf deploy/api-proxy.conf /etc/nginx/
COPY --from=build /build/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
