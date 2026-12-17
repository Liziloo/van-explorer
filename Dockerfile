FROM node:24-slim

ENV NODE_ENV=production

WORKDIR /app

# Install production dependencies only (devDependencies such as supertest
# and live-server are not needed at runtime). better-sqlite3 bundles
# prebuilt binaries in its package and sharp uses @img/sharp-* optional
# dependencies, so no build tools or install scripts are needed on
# slim/glibc; the require-check below fails the build if that ever changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts \
    && node -e "const D=require('better-sqlite3'); new D(':memory:'); require('sharp')"

# Copy only what the server needs at runtime. Copying an explicit
# allowlist (instead of `COPY . .`) keeps .env, .git, node_modules/,
# and the local ./data database/uploads out of the image; persistent
# data is supplied at runtime via the ./data:/app/data volume.
COPY index.html service-worker.js ./
COPY server ./server
COPY src ./src
COPY styles ./styles
COPY shared ./shared

COPY docker-entrypoint.sh ./

# Stamp a production CACHE_NAME into service-worker.js and create the data
# directory. The entrypoint (setpriv is part of the base image's essential
# util-linux package) fixes the data directory ownership at startup and
# drops root.
RUN npm run build \
    && mkdir -p data/uploads

EXPOSE 3000

ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]
CMD ["node", "server/index.js"]
