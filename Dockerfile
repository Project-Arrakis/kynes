# Kynes: the public live map. One process, one port, no secrets, and no map pictures inside the image (the marker icons in src/map/web/icons/ are part of the code, see NOTICE).
#
#   docker build -t kynes .
#   docker run --rm -p 127.0.0.1:3102:3102 \
#     -e KYNES_CONSOLE_URL=http://console.internal:8088 -e KYNES_API_KEY_FILE=/run/secrets/kynes_api_key \
#     -v ./secrets/kynes_api_key:/run/secrets/kynes_api_key:ro -v ./assets:/assets:ro kynes
#
# The key file and the pictures are mounted at run time (see deploy/docker-compose.example.yml).
# Pinned by digest (#194): a moved tag cannot change what is built. Dependabot (docker) proposes the next digest; keep the tag, change only what a review reads.
FROM node:22.24.0-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

ENV NODE_ENV=production \
    KYNES_HOST=0.0.0.0 \
    KYNES_PORT=3102 \
    KYNES_ASSETS_DIR=/assets

# The base image is rebuilt only now and then: take the fixed Debian packages that exist today (trivy-image fails on fixable HIGH findings).
# hadolint ignore=DL3005
RUN apt-get update && apt-get -y upgrade && apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
# npm, npx and corepack are only needed to install; the base image ships an npm with known node-tar findings, so they are
# removed once the dependencies are in. The service itself runs on node alone.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
       /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY src ./src
COPY scripts ./scripts
# The release notes the page shows (#465): the one folder of docs/ the service reads (.dockerignore takes it back).
COPY docs/discord ./docs/discord

# A fixed, unprivileged user. /assets is where the pictures are mounted (read-only).
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin kynes \
    && mkdir /assets && chown kynes:kynes /assets
USER 10001:10001

EXPOSE 3102
# The port and the path prefix are read from the same settings the service uses, so a changed KYNES_PORT or a KYNES_BASE_PATH is still checked.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.KYNES_PORT||process.env.MENTAT_MAP_PORT||3102)+(process.env.KYNES_BASE_PATH||'').trim()+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "src/map/main.js"]
