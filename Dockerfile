# Paanagam Intelligence — Standalone Google Cloud Run Production Dockerfile
# Preserves existing Firebase project (gen-lang-client-0958063085) & Firestore database
# (ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7) without preview cookie gating.

FROM node:24-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
ARG VITE_FIREBASE_API_KEY
RUN VITE_FIREBASE_API_KEY="$VITE_FIREBASE_API_KEY" npm run build

FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

# Copy runtime application, built frontend (dist/), and dependencies (including tsx for server.ts)
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src ./src
COPY --from=builder /app/firebase-applet-config.json ./firebase-applet-config.json

# Writable metadata-only directory owned by non-root user
RUN mkdir -p /app/.data && chown -R node:node /app/.data

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--import", "tsx", "server.ts"]
