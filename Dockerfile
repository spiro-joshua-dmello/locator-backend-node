FROM oven/bun:1.1.34-debian AS build

ENV NODE_ENV=production

WORKDIR /app

COPY . .

RUN bun install --frozen-lockfile --production

RUN bun run build

FROM oven/bun:1.1.34-debian AS runtime

ENV NODE_ENV=production

WORKDIR /usr/src/app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/dist ./dist

USER bun

ENTRYPOINT [ "bun", "run", "start" ]