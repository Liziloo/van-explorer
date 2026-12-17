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

# Stamp a production CACHE_NAME into service-worker.js, create the
# data directory (mounted over by Compose), and hand the app to the
# unprivileged `node` user.
RUN npm run build \
    && mkdir -p data/uploads \
    && chown -R node:node /app

EXPOSE 3000

USER node

CMD ["npm", "start"]
