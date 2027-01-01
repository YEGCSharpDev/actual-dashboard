# ==========================================
# STAGE 1: BUILDER
# ==========================================
FROM node:24-alpine AS builder

# Install build dependencies for native C++ modules (like better-sqlite3)
RUN apk add --no-cache python3 make g++ py3-setuptools
ENV PYTHON=/usr/bin/python3

WORKDIR /app

# Copy package descriptors
COPY package*.json ./
COPY frontend/package*.json ./frontend/

# Install dependencies for both backend and frontend
RUN npm ci && npm ci --prefix frontend

# Copy source code
COPY backend ./backend
COPY frontend ./frontend
COPY shared ./shared

# Build both frontend and backend
RUN npm run build

# Remove development dependencies to keep final image minimal (maintaining native builds)
RUN npm prune --omit=dev

# ==========================================
# STAGE 2: RUNNER
# ==========================================
FROM node:24-alpine AS runner

WORKDIR /app

# Apply latest Alpine OS security patches
RUN apk upgrade --no-cache

# Set production environment
ENV NODE_ENV=production

# Copy package descriptors
COPY --chown=node:node package*.json ./

# Copy compiled backend, built frontend, and production node_modules from builder
COPY --chown=node:node --from=builder /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/dist ./dist
COPY --chown=node:node --from=builder /app/frontend/dist ./frontend/dist

RUN mkdir -p /app/.actual-data && chown node:node /app/.actual-data

USER node

# Expose port
EXPOSE 3000

# Native healthcheck using node fetch (supported in Node 18+)
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://localhost:3000/api/status').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

# Start the server
CMD ["node", "dist/backend/server.js"]
