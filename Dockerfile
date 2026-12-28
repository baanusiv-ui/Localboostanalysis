FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
COPY supabase-runtime/package*.json ./supabase-runtime/
RUN npm ci --ignore-scripts && npm ci --prefix supabase-runtime --ignore-scripts
COPY . .
RUN npm run build
USER node
CMD ["node","--import","tsx","supabase-runtime/launch.mjs","--studio"]
