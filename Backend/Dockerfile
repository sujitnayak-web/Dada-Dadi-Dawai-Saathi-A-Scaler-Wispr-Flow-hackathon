# syntax=docker/dockerfile:1

# ---- Stage 1: install production dependencies ----
# Node 22 on purpose: the database library (better-sqlite3) has no ready-made build for Node 24.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
# Build tools are only used if better-sqlite3 has to compile. They are not kept in the final image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---- Stage 2: small runtime image ----
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    DEMO_MODE=true \
    DB_PATH=/data/dadi.db \
    FRONTEND_ORIGIN=http://localhost:5173
# DEMO_MODE=true makes reminders fast for live demos. Use false for real timings.
# FRONTEND_ORIGIN is the address the frontend runs on (CORS). Separate several with commas.
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY scripts ./scripts
COPY public ./public
# The database lives in /data so it survives restarts (see the volume below).
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Run node directly (not npm) so the stop signal reaches the app and it shuts down cleanly.
CMD ["node", "src/server.js"]
