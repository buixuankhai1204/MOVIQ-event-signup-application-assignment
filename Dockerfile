FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/package.json
RUN npm ci --workspaces=false
COPY tsconfig.json tsconfig.build.json ./
COPY src src
RUN npx tsc -p tsconfig.build.json

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/package.json
RUN npm ci --omit=dev --workspaces=false

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY package.json ./
COPY db db
COPY <<'EOF2' /app/prepare.mjs
import process from "node:process";
import { createPool, requireDatabaseUrl, runMigrations, runSeed } from "./dist/repository/pg/index.js";

const pool = createPool(requireDatabaseUrl());
try {
  const applied = await runMigrations(pool);
  process.stdout.write(applied.length > 0 ? `applied: ${applied.join(", ")}\n` : "no pending migrations\n");
  if (process.env.SEED_ON_START === "true") {
    await runSeed(pool);
    process.stdout.write("seeded\n");
  }
} finally {
  await pool.end();
}
EOF2
USER node
EXPOSE 3000
CMD ["sh", "-c", "node prepare.mjs && exec node dist/index.js"]
