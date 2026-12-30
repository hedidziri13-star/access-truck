# Build : Bun 1.3.10, install des dépendances npm, build client + serveur.
FROM oven/bun:1.3.10 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

# Exécution : le serveur bundle (server/dist) + le client (client/dist) +
# les migrations (drizzle/). Aucune node_modules nécessaire à l'exécution
# (Bun.build a tout regroupé dans server/dist/index.js, sauf bun:sqlite).
FROM oven/bun:1.3.10-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/client/dist ./client/dist
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/package.json ./package.json
# Volume persistant Railway monté sur /data (DATABASE_PATH=/data/app.db).
# (Pas d'instruction VOLUME ici : Railway refuse VOLUME dans le Dockerfile,
# le volume Railway sur /data le remplace.)
EXPOSE 3000
CMD ["bun", "./server/dist/index.js"]
