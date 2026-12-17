FROM node:24-slim

ENV NODE_ENV=production

WORKDIR /app

# Install production dependencies only (devDependencies such as supertest
# and live-server are not needed at runtime). better-sqlite3 and sharp
# ship prebuilt binaries for Node 24 on slim/glibc, so no build tools
# are required here.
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
# directory. The entrypoint fixes its ownership at startup, then drops root.
RUN npm run build \
    && mkdir -p data/uploads \
    && setpriv --version

EXPOSE 3000

ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]
CMD ["node", "server/index.js"]